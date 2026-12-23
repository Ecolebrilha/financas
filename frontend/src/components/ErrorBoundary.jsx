import { Component } from 'react';

// Um erro numa tela mostra esta mensagem em vez de apagar o app inteiro. O
// Layout remonta isto a cada troca de rota, então dá pra seguir navegando.
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error(error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="text-center py-16 space-y-3">
        <p className="font-semibold">Essa tela deu erro.</p>
        <p className="text-sm text-muted">Seus lançamentos estão salvos. Recarregue ou vá pra outra aba.</p>
        <p className="text-xs text-muted break-words">{String(this.state.error?.message || this.state.error)}</p>
        <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-blue-600 text-white font-semibold px-5 py-2.5">
          Recarregar
        </button>
      </div>
    );
  }
}
