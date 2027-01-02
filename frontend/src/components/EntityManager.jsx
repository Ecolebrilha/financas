import { useState } from 'react';
import Modal from './Modal';
import { TextField, NumberField, MoneyField, SelectField, PrimaryButton } from './fields';
import { IconChevronRight, IconPlus } from './icons';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';

function FieldInput({ field, value, onChange }) {
  const hint = field.hint && <p className="text-xs text-muted mt-1">{field.hint}</p>;
  const props = { label: field.label, value: value ?? '', onChange: (e) => onChange(e.target.value), required: field.required };
  if (field.type === 'select') {
    return (
      <div>
        <SelectField {...props}>
          {field.required ? (
            <option value="" disabled>
              Selecione
            </option>
          ) : (
            <option value="">{field.emptyLabel || 'Nenhuma'}</option>
          )}
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        {hint}
      </div>
    );
  }
  if (field.type === 'color') {
    return (
      <label className="block">
        <span className="block text-sm font-medium text-ink2 dark:text-ink2dk mb-1">{field.label}</span>
        <input
          type="color"
          className="h-11 w-16 rounded-lg border border-black/10 dark:border-white/15 bg-transparent"
          value={value || '#64748b'}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    );
  }
  if (field.type === 'checkbox') {
    return (
      <label className="flex items-start gap-2 text-sm text-ink2 dark:text-ink2dk">
        <input type="checkbox" className="h-4 w-4 mt-0.5" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
        <span>
          {field.label}
          {field.hint && <span className="block text-xs text-muted">{field.hint}</span>}
        </span>
      </label>
    );
  }
  return (
    <div>
      {field.type === 'number' ? (
        <NumberField {...props} step="1" min={field.min} max={field.max} />
      ) : field.type === 'money' ? (
        <MoneyField {...props} min={field.min} />
      ) : (
        <TextField {...props} />
      )}
      {hint}
    </div>
  );
}

const isEmpty = (v) => v === '' || v === null || v === undefined || v === false;

function EntityForm({ fields, initial, onSubmit, onCancel, onToggleActive, saving }) {
  const [values, setValues] = useState(() => {
    const v = {};
    for (const f of fields) v[f.key] = initial?.[f.key] ?? (f.type === 'checkbox' ? false : '');
    return v;
  });
  const advanced = fields.filter((f) => f.advanced);
  // Recolhido, a não ser que este item já use alguma opção avançada.
  const [showAdvanced, setShowAdvanced] = useState(advanced.some((f) => !isEmpty(values[f.key])));

  function handleSubmit(e) {
    e.preventDefault();
    const payload = { ...values };
    for (const f of fields) {
      if (f.type === 'number' || f.type === 'money') {
        payload[f.key] = payload[f.key] === '' || payload[f.key] === null ? null : Number(payload[f.key]);
      }
    }
    onSubmit(payload);
  }

  const renderField = (f) =>
    (!f.showIf || f.showIf(values) || !isEmpty(values[f.key])) && (
      <FieldInput key={f.key} field={f} value={values[f.key]} onChange={(val) => setValues((v) => ({ ...v, [f.key]: val }))} />
    );

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {fields.filter((f) => !f.advanced).map(renderField)}
      {advanced.length > 0 && (
        <button type="button" onClick={() => setShowAdvanced((v) => !v)} aria-expanded={showAdvanced} className="text-sm font-medium text-accent py-1">
          {showAdvanced ? 'Menos opções' : 'Casos especiais (Renner, Flash, anuidade)'}
        </button>
      )}
      {showAdvanced && advanced.map(renderField)}
      <div className="flex gap-2 pt-1">
        <button type="button" onClick={onCancel} className="flex-1 rounded-xl border border-black/10 dark:border-white/15 py-3 font-medium">
          Cancelar
        </button>
        <PrimaryButton className="flex-1" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar'}
        </PrimaryButton>
      </div>
      {onToggleActive && (
        <button
          type="button"
          onClick={onToggleActive}
          className={`w-full py-2 text-sm font-medium ${initial.active ? 'text-criticaldk' : 'text-accent'}`}
        >
          {initial.active ? 'Inativar' : 'Reativar'}
        </button>
      )}
    </form>
  );
}

// Gerenciador CRUD genérico pras entidades de apoio (pessoas, categorias,
// métodos de pagamento): mesma lista + form de criar/editar + inativar.
export default function EntityManager({ labels, api, items, fields, describe, onChanged, initialEditId }) {
  const showToast = useToast();
  const confirm = useConfirm();
  const [creating, setCreating] = useState(false);
  // initialEditId: veio de outra tela pra editar um item específico.
  const [editingItem, setEditingItem] = useState(() => items.find((i) => i.id === initialEditId) ?? null);
  const [saving, setSaving] = useState(false);
  const [showInactive, setShowInactive] = useState(false);

  async function run(action, message, close) {
    setSaving(true);
    try {
      await action();
      showToast(message);
      close();
      onChanged();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive() {
    const item = editingItem;
    if (item.active) {
      const ok = await confirm({
        title: `Inativar ${item.name}?`,
        message: 'Some dos novos lançamentos, mas o histórico continua igual. Dá pra reativar quando quiser.',
        options: [{ value: true, label: 'Inativar', danger: true }],
      });
      if (!ok) return;
    }
    run(
      () => (item.active ? api.remove(item.id) : api.update(item.id, { active: true })),
      item.active ? `${item.name} foi inativado.` : `${item.name} voltou.`,
      () => setEditingItem(null),
    );
  }

  const visible = items.filter((i) => showInactive || i.active);
  const inactiveCount = items.filter((i) => !i.active).length;

  return (
    <div>
      <button
        type="button"
        onClick={() => setCreating(true)}
        className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-black/10 dark:border-white/15 py-2.5 mb-2 text-sm font-medium text-accent"
      >
        <IconPlus width={16} height={16} /> {labels.add}
      </button>

      {visible.length === 0 ? (
        <p className="text-sm text-muted py-2">Nada cadastrado ainda.</p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {visible.map((item) => {
            const detail = describe?.(item);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setEditingItem(item)}
                  className={`w-full py-3 flex items-center gap-3 text-left active:opacity-60 ${!item.active ? 'opacity-50' : ''}`}
                >
                  {item.icon ? (
                    <span className="w-5 text-center shrink-0">{item.icon}</span>
                  ) : (
                    item.color && <span className="w-3 h-3 mx-1 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium truncate">
                      {item.name}
                      {!item.active && ' (inativo)'}
                    </span>
                    {detail && <span className="block text-xs text-muted">{detail}</span>}
                  </span>
                  <IconChevronRight width={16} height={16} className="shrink-0 text-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {inactiveCount > 0 && (
        <button type="button" onClick={() => setShowInactive((v) => !v)} className="mt-2 py-1 text-sm font-medium text-accent">
          {showInactive ? 'Esconder inativos' : `Mostrar inativos (${inactiveCount})`}
        </button>
      )}

      {creating && (
        <Modal title={labels.add} onClose={() => setCreating(false)}>
          <EntityForm
            fields={fields}
            onSubmit={(values) => run(() => api.create(values), 'Cadastrado!', () => setCreating(false))}
            onCancel={() => setCreating(false)}
            saving={saving}
          />
        </Modal>
      )}

      {editingItem && (
        <Modal title={labels.edit} onClose={() => setEditingItem(null)}>
          <EntityForm
            fields={fields}
            initial={editingItem}
            onSubmit={(values) => run(() => api.update(editingItem.id, values), 'Atualizado!', () => setEditingItem(null))}
            onCancel={() => setEditingItem(null)}
            onToggleActive={toggleActive}
            saving={saving}
          />
        </Modal>
      )}
    </div>
  );
}
