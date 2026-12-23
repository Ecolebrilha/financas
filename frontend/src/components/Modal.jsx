import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { IconClose } from './icons';

// Janelas abertas, da mais antiga pra mais nova: o Esc fecha só a de cima.
const openModals = [];

// Vai pro <body> por portal: cada janela fica acima de tudo, e tocar fora de
// uma aberta dentro de outra fecha só a de cima.
export default function Modal({ title, onClose, children, layer }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const id = {};
    openModals.push(id);
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape' && openModals[openModals.length - 1] === id) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      openModals.splice(openModals.indexOf(id), 1);
      if (openModals.length === 0) document.body.style.overflow = '';
    };
  }, []);

  return createPortal(
    <div
      className={`fixed inset-0 flex items-end sm:items-center justify-center bg-black/60 ${layer === 'top' ? 'z-40' : 'z-30'}`}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className="bg-surface dark:bg-surfacedk rounded-t-2xl sm:rounded-2xl w-full sm:max-w-md max-h-[90vh] overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 -mx-4 px-4 py-3 flex items-center justify-between gap-3 bg-surface dark:bg-surfacedk">
          <h2 className="text-lg font-semibold min-w-0">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            aria-label="Fechar"
          >
            <IconClose width={20} height={20} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
