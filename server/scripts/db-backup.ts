/**
 * SAO LƯU VÀ KHÔI PHỤC DATABASE (mục 13: có backup và khả năng khôi phục dữ liệu).
 *
 * Hệ thống không lưu file (hồ sơ, ảnh, biên bản do người dùng tự lưu bên ngoài), nên chỉ cần sao lưu database.
 * Dùng pg_dump / pg_restore của PostgreSQL — mặc định chạy BÊN TRONG container Docker "eurowindow-db"
 * (máy không cần cài PostgreSQL). Đặt PG_CONTAINER="" để dùng pg_dump cài trên máy.
 *
 *   npm run backup                          tạo bản sao lưu mới vào thư mục backups/ (giữ 14 bản gần nhất)
 *   npm run backup:list                     liệt kê các bản sao lưu
 *   npm run backup:verify [-- <file>]       khôi phục thử vào DB nháp, so số dòng từng bảng với lúc sao lưu, rồi xoá DB nháp
 *   npm run backup:restore -- <file>        khôi phục vào DB nháp "eurowindow_restore" để xem lại (không đụng DB chính)
 *   npm run backup:restore -- <file> --target eurowindow --yes
 *                                           GHI ĐÈ database chính — dừng API trước khi chạy
 *
 * Biến môi trường: BACKUP_DIR (mặc định ../backups), BACKUP_KEEP (mặc định 14), PG_CONTAINER (mặc định eurowindow-db).
 */
import 'dotenv/config';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const here = path.dirname(fileURLToPath(import.meta.url));
const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR ?? path.join(here, '..', '..', 'backups'));
const KEEP = Number(process.env.BACKUP_KEEP ?? 14);
const CONTAINER = process.env.PG_CONTAINER ?? 'eurowindow-db';
const SCRATCH_DB = 'eurowindow_restore';
const VERIFY_DB = 'eurowindow_verify';

// ───────── Kết nối: tách từ DATABASE_URL ─────────
const url = new URL(process.env.DATABASE_URL ?? '');
const DB = {
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  host: url.hostname,
  port: url.port || '5432',
  name: url.pathname.replace(/^\//, ''),
  schema: url.searchParams.get('schema') ?? 'public',
};
const urlFor = (dbName: string) => {
  const u = new URL(url.toString());
  u.pathname = `/${dbName}`;
  return u.toString();
};

/**
 * Chạy một công cụ PostgreSQL (pg_dump, pg_restore, psql). Trong container thì gọi qua "docker exec",
 * kết nối bằng socket nội bộ của container; ngoài container thì dùng host/port của DATABASE_URL.
 */
function pg(tool: string, args: string[], io: { stdin?: NodeJS.ReadableStream; stdout?: NodeJS.WritableStream } = {}) {
  const conn = CONTAINER ? ['-U', DB.user] : ['-U', DB.user, '-h', DB.host, '-p', DB.port];
  const [cmd, full] = CONTAINER
    ? ['docker', ['exec', '-i', '-e', `PGPASSWORD=${DB.password}`, CONTAINER, tool, ...conn, ...args]]
    : [tool, [...conn, ...args]];
  return new Promise<string>((resolve, reject) => {
    const child = spawn(cmd, full, { env: { ...process.env, PGPASSWORD: DB.password }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    if (io.stdout) child.stdout.pipe(io.stdout);
    else child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    if (io.stdin) io.stdin.pipe(child.stdin);
    else child.stdin.end();
    child.on('error', (e) => reject(new Error(`Không chạy được ${cmd}: ${e.message}${CONTAINER ? ' — Docker Desktop đã bật chưa?' : ''}`)));
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${tool} lỗi (mã ${code}): ${err.trim()}`))));
  });
}

const psql = (db: string, sql: string) => pg('psql', ['-d', db, '-v', 'ON_ERROR_STOP=1', '-tAc', sql]);

/** Số dòng từng bảng của schema — dùng để đối chiếu bản sao lưu với bản khôi phục. */
async function rowCounts(dbName: string, schema: string): Promise<Record<string, number>> {
  const prisma = new PrismaClient({ datasources: { db: { url: urlFor(dbName) } } });
  try {
    const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ${schema} AND table_type = 'BASE TABLE' ORDER BY table_name`;
    const out: Record<string, number> = {};
    for (const { t } of tables) {
      const [r] = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${schema}"."${t.replace(/"/g, '""')}"`);
      out[t] = Number(r.n);
    }
    return out;
  } finally {
    await prisma.$disconnect();
  }
}

const stampNow = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

async function listBackups() {
  await fs.mkdir(BACKUP_DIR, { recursive: true });
  const names = (await fs.readdir(BACKUP_DIR)).filter((f) => /^eurowindow-.*\.dump$/.test(f)).sort();
  return Promise.all(names.map(async (f) => ({ file: path.join(BACKUP_DIR, f), size: (await fs.stat(path.join(BACKUP_DIR, f))).size })));
}

// ───────── Sao lưu ─────────
async function backup() {
  await fs.mkdir(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, `eurowindow-${stampNow()}.dump`);
  const t0 = Date.now();
  // Đếm dòng TRƯỚC khi dump để biên bản sao lưu ghi đúng trạng thái lúc sao lưu
  const counts = await rowCounts(DB.name, DB.schema);
  // -Fc: định dạng nén của PostgreSQL, khôi phục chọn lọc được; -n: chỉ schema dữ liệu thật (bỏ schema test)
  const tmp = `${file}.part`;
  await pg('pg_dump', ['-d', DB.name, '-n', DB.schema, '-Fc', '--no-owner', '--no-privileges'], { stdout: createWriteStream(tmp) });
  await fs.rename(tmp, file);
  const size = (await fs.stat(file)).size;
  const manifest = {
    createdAt: new Date().toISOString(),
    database: DB.name,
    schema: DB.schema,
    size,
    totalRows: Object.values(counts).reduce((s, n) => s + n, 0),
    tables: counts,
  };
  await fs.writeFile(file.replace(/\.dump$/, '.json'), JSON.stringify(manifest, null, 2));
  console.log(`Đã sao lưu: ${file}`);
  console.log(`  ${fmtSize(size)} · ${Object.keys(counts).length} bảng · ${manifest.totalRows.toLocaleString('vi-VN')} dòng · ${((Date.now() - t0) / 1000).toFixed(1)} giây`);

  // Giữ KEEP bản gần nhất; bản cũ hơn bị xoá (kèm biên bản .json)
  const all = await listBackups();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP))) {
    await fs.rm(old.file, { force: true });
    await fs.rm(old.file.replace(/\.dump$/, '.json'), { force: true });
    console.log(`  Xoá bản cũ: ${path.basename(old.file)}`);
  }
  return file;
}

// ───────── Khôi phục ─────────
async function recreate(db: string) {
  await psql('postgres', `DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);
  await psql('postgres', `CREATE DATABASE "${db}"`);
}

async function restoreInto(file: string, db: string) {
  // --clean --if-exists: xoá đối tượng cũ trước khi tạo lại; --single-transaction: lỗi giữa chừng thì không đổi gì
  await psql(db, `CREATE SCHEMA IF NOT EXISTS "${DB.schema}"`);
  await pg('pg_restore', ['-d', db, '--clean', '--if-exists', '--no-owner', '--no-privileges', '--single-transaction'], { stdin: createReadStream(file) });
}

async function resolveFile(arg?: string) {
  if (arg) return path.resolve(arg);
  const all = await listBackups();
  if (!all.length) throw new Error(`Chưa có bản sao lưu nào trong ${BACKUP_DIR}`);
  return all[all.length - 1].file;
}

async function restore(fileArg: string | undefined, target: string, yes: boolean) {
  const file = await resolveFile(fileArg);
  if (target === DB.name) {
    if (!yes) throw new Error(`Khôi phục vào database chính "${target}" sẽ GHI ĐÈ toàn bộ dữ liệu hiện tại. Dừng API rồi chạy lại kèm --yes.`);
    // Lưới an toàn: sao lưu trạng thái hiện tại trước khi ghi đè
    console.log('Sao lưu trạng thái hiện tại trước khi ghi đè…');
    await backup();
    await restoreInto(file, target);
  } else {
    await recreate(target);
    await restoreInto(file, target);
  }
  console.log(`Đã khôi phục ${path.basename(file)} vào database "${target}"`);
}

// ───────── Kiểm tra bản sao lưu ─────────
async function verify(fileArg?: string) {
  const file = await resolveFile(fileArg);
  const manifest = JSON.parse(await fs.readFile(file.replace(/\.dump$/, '.json'), 'utf8')) as { tables: Record<string, number>; createdAt: string };
  const t0 = Date.now();
  await recreate(VERIFY_DB);
  try {
    await restoreInto(file, VERIFY_DB);
    const restored = await rowCounts(VERIFY_DB, DB.schema);
    const tables = [...new Set([...Object.keys(manifest.tables), ...Object.keys(restored)])].sort();
    const diff = tables.filter((t) => manifest.tables[t] !== restored[t]);
    console.log(`Kiểm tra ${path.basename(file)} (sao lưu lúc ${new Date(manifest.createdAt).toLocaleString('vi-VN')})`);
    for (const t of tables.filter((x) => (manifest.tables[x] ?? 0) > 0 || restored[x])) {
      const ok = manifest.tables[t] === restored[t];
      console.log(`  ${t.padEnd(26)} ${String(manifest.tables[t] ?? '—').padStart(8)} → ${String(restored[t] ?? '—').padStart(8)}  ${ok ? 'khớp' : 'LỆCH'}`);
    }
    console.log(diff.length ? `\nLỆCH ${diff.length} bảng: ${diff.join(', ')}` : `\nBản sao lưu khôi phục được, ${tables.length} bảng khớp số dòng (${((Date.now() - t0) / 1000).toFixed(1)} giây)`);
    if (diff.length) process.exitCode = 1;
  } finally {
    await psql('postgres', `DROP DATABASE IF EXISTS "${VERIFY_DB}" WITH (FORCE)`);
  }
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const flag = (n: string) => rest.includes(n);
  const opt = (n: string) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : undefined);
  const positional = rest.filter((a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1] === '--target'));
  switch (cmd) {
    case 'backup':
      await backup();
      break;
    case 'list':
      for (const b of await listBackups()) console.log(`${path.basename(b.file)}  ${fmtSize(b.size)}`);
      console.log(`Thư mục: ${BACKUP_DIR}`);
      break;
    case 'verify':
      await verify(positional[0]);
      break;
    case 'restore':
      await restore(positional[0], opt('--target') ?? SCRATCH_DB, flag('--yes'));
      break;
    default:
      console.log('Lệnh: backup | list | verify [file] | restore [file] [--target <db> --yes]');
      process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
