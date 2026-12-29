import { Component, type ReactNode } from "react";
import { dictionary, type Lang } from "../i18n";

/** Never leave a blank page: say what broke, in words that can be copied and sent. */
export class ErrorScreen extends Component<{ lang: Lang; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { t } = dictionary(this.props.lang);
    return (
      <main className="signin">
        <form onSubmit={(e) => e.preventDefault()}>
          <h1>{t.crashed}</h1>
          <p className="message">{error.message}</p>
          <button className="primary" type="button" onClick={() => location.reload()}>{t.reload}</button>
        </form>
      </main>
    );
  }
}
