import { useEffect, useRef, useState } from 'react';
import { formatMoneyInput, parseMoney } from '../lib/format';

const inputClass =
  'w-full rounded-xl border border-black/10 dark:border-white/15 bg-white dark:bg-white/5 px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-blue-400 dark:text-white';

function Wrapper({ label, children }) {
  return (
    <label className="block">
      {label && <span className="block text-sm font-medium text-ink2 dark:text-ink2dk mb-1">{label}</span>}
      {children}
    </label>
  );
}

export function TextField({ label, inputRef, ...props }) {
  return (
    <Wrapper label={label}>
      <input ref={inputRef} type="text" className={inputClass} {...props} />
    </Wrapper>
  );
}

export function NumberField({ label, ...props }) {
  return (
    <Wrapper label={label}>
      <input type="number" inputMode="decimal" step="0.01" className={inputClass} {...props} />
    </Wrapper>
  );
}

// Campo de dinheiro: aceita "25,90", "1.234,56" ou "25.9" e formata ao sair.
// Pra quem usa, se comporta como o NumberField: `value` e o e.target.value do
// onChange são o número em texto com ponto ("25.9"), ou '' se vazio/inválido.
export function MoneyField({ label, value, onChange, min, allowNegative = false, big = false, hint, inputRef, required, ...props }) {
  const [text, setText] = useState(() => (value === '' || value == null ? '' : formatMoneyInput(Number(value))));
  const innerRef = useRef(null);
  const ref = inputRef || innerRef;
  const sent = useRef(value == null ? '' : String(value));

  // Valor trocado por fora (formulário limpo, sugestão aplicada).
  useEffect(() => {
    const incoming = value == null ? '' : String(value);
    if (incoming === sent.current) return;
    sent.current = incoming;
    setText(incoming === '' ? '' : formatMoneyInput(Number(incoming)));
  }, [value]);

  const parsed = parseMoney(text);
  let problem = '';
  if (text.trim() && parsed === null) problem = 'Digite um valor, ex: 25,90';
  else if (parsed !== null && min !== undefined && parsed < Number(min)) {
    problem = Number(min) > 0 ? 'O valor precisa ser maior que zero' : 'O valor não pode ser negativo';
  }
  useEffect(() => {
    ref.current?.setCustomValidity(problem);
  }, [problem, ref]);

  function update(next) {
    setText(next);
    const n = parseMoney(next);
    sent.current = n === null ? '' : String(n);
    onChange({ target: { value: sent.current, type: 'text' } });
  }

  return (
    <Wrapper label={label}>
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <span className={`absolute left-3 inset-y-0 flex items-center pointer-events-none text-muted ${big ? 'text-xl' : 'text-sm'}`}>R$</span>
          <input
            {...props}
            ref={ref}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            required={required}
            className={`${inputClass} tabular-nums ${big ? 'pl-12 !text-2xl font-bold' : 'pl-10'}`}
            value={text}
            onChange={(e) => update(e.target.value.replace(allowNegative ? /[^\d.,-]/g : /[^\d.,]/g, ''))}
            onBlur={() => parsed !== null && setText(formatMoneyInput(parsed))}
          />
        </div>
        {allowNegative && (
          <button
            type="button"
            onClick={() => parsed && update(formatMoneyInput(-parsed))}
            className="shrink-0 rounded-xl border border-black/10 dark:border-white/15 px-3 text-sm font-medium"
            title="O teclado do celular não tem o sinal de menos"
          >
            {parsed < 0 ? 'Negativo' : 'Positivo'}
          </button>
        )}
      </div>
      {problem ? (
        <span className="block text-xs mt-1 text-criticaldk">{problem}</span>
      ) : (
        hint && <span className="block text-xs mt-1 text-muted">{hint}</span>
      )}
    </Wrapper>
  );
}

// Escolha única em botões, com as opções mais usadas na frente e o resto
// atrás de "Mais". A opção escolhida sempre aparece, mesmo sendo do resto.
export function ChipPicker({ label, options, value, onChange, visible = 6, note }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? options : options.slice(0, visible);
  const selected = options.find((o) => o.value === value);
  if (selected && !shown.includes(selected)) shown.push(selected);
  const hidden = options.length - shown.length;

  return (
    <div role="radiogroup" aria-label={label}>
      {label && (
        <span className="block text-sm font-medium text-ink2 dark:text-ink2dk mb-1">
          {label}
          {note && <span className="font-normal text-muted"> · {note}</span>}
        </span>
      )}
      <div className="flex flex-wrap gap-2">
        {shown.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            onClick={() => onChange(o.value)}
            className={`rounded-full px-3 py-2 text-sm font-medium border transition-colors ${
              o.value === value
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'border-black/10 dark:border-white/15 text-ink dark:text-inkdk hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            {o.icon ? `${o.icon} ` : ''}
            {o.label}
          </button>
        ))}
        {(hidden > 0 || expanded) && (
          <button type="button" onClick={() => setExpanded((v) => !v)} className="rounded-full px-3 py-2 text-sm font-medium text-accent">
            {expanded ? 'Mostrar menos' : `Mais ${hidden}`}
          </button>
        )}
      </div>
    </div>
  );
}

export function DateField({ label, ...props }) {
  return (
    <Wrapper label={label}>
      <input type="date" className={inputClass} {...props} />
    </Wrapper>
  );
}

export function MonthField({ label, ...props }) {
  return (
    <Wrapper label={label}>
      <input type="month" className={inputClass} {...props} />
    </Wrapper>
  );
}

export function TextAreaField({ label, ...props }) {
  return (
    <Wrapper label={label}>
      <textarea className={inputClass} rows={2} {...props} />
    </Wrapper>
  );
}

export function SelectField({ label, children, ...props }) {
  return (
    <Wrapper label={label}>
      <select className={inputClass} {...props}>
        {children}
      </select>
    </Wrapper>
  );
}

export function SegmentedControl({ options, value, onChange }) {
  return (
    <div className="grid rounded-xl bg-black/5 dark:bg-white/10 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`py-2 rounded-lg text-sm font-medium transition-colors ${
            value === opt.value ? 'bg-surface dark:bg-surfacedk shadow text-ink dark:text-inkdk' : 'text-muted'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function PrimaryButton({ children, className = '', ...props }) {
  return (
    <button
      type="submit"
      className={`w-full rounded-xl bg-blue-600 text-white font-semibold py-3 text-base active:scale-[0.99] disabled:opacity-50 ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
