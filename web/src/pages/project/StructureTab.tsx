import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Button, Card, ConfirmDialog, EmptyState, ErrorBox, Field, Modal, Spinner } from '../../components/ui';
import type { BlockNode } from '../../lib/types';
import { Link } from 'react-router-dom';

type Kind = 'block' | 'floor' | 'area';
interface EditState {
  kind: Kind;
  id?: string;
  parentId?: string;
  code: string;
  name: string;
  axis?: string;
  sortOrder?: string;
}

const KIND_LABEL: Record<Kind, string> = { block: 'Block', floor: 'Tầng', area: 'Khu vực' };
const PATH: Record<Kind, string> = { block: 'blocks', floor: 'floors', area: 'areas' };

export function StructureTab() {
  const { projectId, can } = useProject();
  const editable = can('PROJECT_STRUCTURE');
  const qc = useQueryClient();
  const toast = useToast();
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [edit, setEdit] = useState<EditState | null>(null);
  const [del, setDel] = useState<{ kind: Kind; id: string; label: string } | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['tree', projectId] });
    qc.invalidateQueries({ queryKey: ['stats', projectId] });
  };

  const save = useMutation({
    mutationFn: (e: EditState) => {
      const body: Record<string, unknown> = { code: e.code, name: e.name };
      if (e.sortOrder) body.sortOrder = Number(e.sortOrder);
      if (e.kind === 'area') body.axis = e.axis ?? '';
      if (!e.id && e.kind === 'floor') body.blockId = e.parentId;
      if (!e.id && e.kind === 'area') body.floorId = e.parentId;
      const url = `/projects/${projectId}/${PATH[e.kind]}${e.id ? `/${e.id}` : ''}`;
      return e.id ? api.put(url, body) : api.post(url, body);
    },
    onSuccess: () => {
      toast.success('Đã lưu');
      setEdit(null);
      refresh();
    },
    onError: toast.error,
  });

  const remove = useMutation({
    mutationFn: (d: { kind: Kind; id: string }) => api.del(`/projects/${projectId}/${PATH[d.kind]}/${d.id}`),
    onSuccess: () => {
      toast.success('Đã xoá');
      setDel(null);
      refresh();
    },
    onError: (e) => {
      toast.error(e);
      setDel(null);
    },
  });

  const toggle = (id: string) => setOpen((s) => ({ ...s, [id]: !s[id] }));
  const actions = (kind: Kind, node: { id: string; code: string; name: string; axis?: string | null; sortOrder?: number }, childKind?: Kind) =>
    editable && (
      <div className="flex shrink-0 items-center gap-0.5">
        {childKind && (
          <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600" title={`Thêm ${KIND_LABEL[childKind]}`} onClick={() => setEdit({ kind: childKind, parentId: node.id, code: '', name: '' })}>
            <Plus className="h-4 w-4" />
          </button>
        )}
        <button
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600"
          title="Sửa"
          onClick={() => setEdit({ kind, id: node.id, code: node.code, name: node.name, axis: node.axis ?? '', sortOrder: node.sortOrder?.toString() })}
        >
          <Pencil className="h-4 w-4" />
        </button>
        <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600" title="Xoá" onClick={() => setDel({ kind, id: node.id, label: `${KIND_LABEL[kind]} ${node.code}` })}>
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    );

  const tree = treeQ.data?.tree ?? [];
  return (
    <Card
      title="Cấu trúc dự án: Block → Tầng → Khu vực"
      actions={editable && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ kind: 'block', code: '', name: '' })}>Thêm Block</Button>}
      bodyClassName="p-0"
    >
      {treeQ.isLoading && <Spinner />}
      <ErrorBox error={treeQ.error} />
      {treeQ.data && tree.length === 0 && (
        <EmptyState title="Chưa có Block nào" description="Thêm Block thủ công hoặc nhập danh sách vị trí từ Excel — hệ thống tự tạo Block, tầng, khu vực còn thiếu." />
      )}
      <ul className="divide-y divide-slate-100">
        {tree.map((b) => (
          <li key={b.id}>
            <div className="flex items-center gap-2 px-4 py-2.5">
              <button className="flex flex-1 items-center gap-2 text-left" onClick={() => toggle(b.id)}>
                {open[b.id] ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
                <span className="font-semibold text-slate-800">Block {b.code}</span>
                <span className="text-sm text-slate-500">{b.name}</span>
                <span className="ml-auto text-xs text-slate-500">
                  {b.floors.length} tầng · {b.positionCount} vị trí
                </span>
              </button>
              {actions('block', b, 'floor')}
            </div>
            {open[b.id] && (
              <ul className="border-t border-slate-100 bg-slate-50/60">
                {b.floors.length === 0 && <li className="px-12 py-2 text-sm text-slate-500">Chưa có tầng</li>}
                {b.floors.map((f) => (
                  <li key={f.id}>
                    <div className="flex items-center gap-2 py-2 pl-10 pr-4">
                      <button className="flex flex-1 items-center gap-2 text-left" onClick={() => toggle(f.id)}>
                        {open[f.id] ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
                        <span className="font-medium text-slate-700">{f.code}</span>
                        <span className="text-sm text-slate-500">{f.name}</span>
                        <span className="ml-auto text-xs text-slate-500">
                          {f.areas.length} khu vực · {f.positionCount} vị trí
                        </span>
                      </button>
                      {actions('floor', f, 'area')}
                    </div>
                    {open[f.id] && (
                      <ul>
                        {f.areas.length === 0 && <li className="py-1.5 pl-20 text-sm text-slate-500">Chưa có khu vực</li>}
                        {f.areas.map((a) => (
                          <li key={a.id} className="flex items-center gap-2 py-1.5 pl-20 pr-4 text-sm">
                            <Link to={`/project?tab=positions&areaId=${a.id}`} className="flex flex-1 items-center gap-2 hover:text-brand-700">
                              <span className="font-medium">{a.code}</span>
                              <span className="text-slate-500">{a.name !== a.code ? a.name : ''}</span>
                              {a.axis && <span className="text-xs text-slate-400">Trục {a.axis}</span>}
                              <span className="ml-auto text-xs text-slate-500">{a.positionCount} vị trí</span>
                            </Link>
                            {actions('area', a)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit ? `${edit.id ? 'Sửa' : 'Thêm'} ${KIND_LABEL[edit.kind]}` : ''}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>Huỷ bỏ</Button>
            <Button loading={save.isPending} onClick={() => edit && save.mutate(edit)}>Lưu</Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-3">
            <Field label="Mã" required hint={edit.kind === 'floor' ? 'Ví dụ T05 hoặc 5 (tự chuẩn hoá thành T05)' : undefined}>
              <input className="input" value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value })} autoFocus />
            </Field>
            <Field label="Tên" required>
              <input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            {edit.kind === 'area' && (
              <Field label="Trục">
                <input className="input" value={edit.axis ?? ''} onChange={(e) => setEdit({ ...edit, axis: e.target.value })} />
              </Field>
            )}
            <Field label="Thứ tự hiển thị">
              <input type="number" className="input" value={edit.sortOrder ?? ''} onChange={(e) => setEdit({ ...edit, sortOrder: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={!!del}
        title="Xác nhận xoá"
        message={`Xoá ${del?.label}? Chỉ xoá được khi không còn dữ liệu bên trong.`}
        danger
        confirmLabel="Xoá"
        loading={remove.isPending}
        onConfirm={() => del && remove.mutate(del)}
        onClose={() => setDel(null)}
      />
    </Card>
  );
}
