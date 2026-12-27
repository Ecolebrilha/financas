import { useState } from 'react';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import { IconPlus } from './icons';

// Seletor de pessoa em pills com ícone + cor próprios, pra identificar
// cada pessoa de cara na hora de lançar um gasto (em vez de um <select>
// de texto simples, fácil de confundir entre pessoas parecidas).
//
// As pessoas da casa ficam sempre à mão; as outras (amigo que usou o seu
// cartão etc) ficam atrás de "Outra pessoa", e só aparecem direto quando
// estão escolhidas. Com `allowNew`, dá pra cadastrar alguém ali mesmo.
//
// Com `multiple`, `value` é um array de ids em vez de um id só, e cada
// toque liga/desliga aquela pessoa na seleção (usado em despesa dividida,
// pra marcar entre quem o valor vai ser rateado).
export default function PersonPicker({ label = 'Pessoa', people, value, onChange, multiple = false, allowNew = false }) {
  const { mainPeopleIds, addPerson } = useAppData();
  const showToast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);

  function isActive(p) {
    return multiple ? value.includes(p.id) : p.id === value;
  }

  function handleClick(p) {
    if (!multiple) {
      setOpen(false);
      return onChange(p.id);
    }
    onChange(value.includes(p.id) ? value.filter((id) => id !== p.id) : [...value, p.id]);
  }

  async function handleAdd() {
    if (!name.trim() || adding) return;
    setAdding(true);
    try {
      const person = await addPerson(name);
      if (!multiple) onChange(person.id);
      else if (!value.includes(person.id)) onChange([...value, person.id]);
      setName('');
      setOpen(false);
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setAdding(false);
    }
  }

  const isMain = (p) => mainPeopleIds.includes(p.id);
  const shown = people.filter((p) => isMain(p) || isActive(p));
  const others = people.filter((p) => !isMain(p) && !isActive(p));

  const renderPill = (p) => {
    const active = isActive(p);
    const color = p.color || '#64748b';
    return (
      <button
        key={p.id}
        type="button"
        aria-pressed={active}
        disabled={adding}
        onClick={() => handleClick(p)}
        className={`flex items-center gap-1.5 max-w-full rounded-full px-3 py-2 text-sm font-medium border-2 transition-colors ${
          active ? 'text-white' : 'bg-transparent text-ink dark:text-inkdk'
        }`}
        style={{ borderColor: color, backgroundColor: active ? color : 'transparent' }}
      >
        <span className="text-base leading-none">{p.icon || '👤'}</span>
        <span className="truncate">{p.name}</span>
      </button>
    );
  };

  return (
    <div>
      <span className="block text-sm font-medium text-ink2 dark:text-ink2dk mb-1">{label}</span>
      <div className="flex flex-wrap gap-2">
        {shown.map(renderPill)}
        {(allowNew || others.length > 0) && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1 rounded-full px-3 py-2 text-sm font-medium border-2 border-dashed border-black/20 dark:border-white/25 text-accent"
          >
            {!open && <IconPlus width={14} height={14} />}
            {open ? 'Fechar' : 'Outra pessoa'}
          </button>
        )}
      </div>

      {open && (
        <div className="mt-2 rounded-xl bg-black/5 dark:bg-white/5 p-3 space-y-3">
          {others.length > 0 && <div className="flex flex-wrap gap-2">{others.map(renderPill)}</div>}
          {allowNew && (
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Nome da pessoa"
                placeholder={others.length > 0 ? 'Ou digite um nome novo' : 'Nome da pessoa'}
                value={name}
                maxLength={40}
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  // Fica dentro do formulário do gasto: Enter aqui só adiciona
                  // a pessoa, não lança o gasto.
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  handleAdd();
                }}
                className="flex-1 min-w-0 rounded-xl border border-black/10 dark:border-white/15 bg-white dark:bg-white/5 px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-blue-400 dark:text-white"
              />
              <button
                type="button"
                onClick={handleAdd}
                disabled={!name.trim() || adding}
                className="shrink-0 rounded-xl bg-blue-600 text-white px-4 text-sm font-semibold disabled:opacity-50"
              >
                {adding ? 'Salvando…' : 'Adicionar'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
