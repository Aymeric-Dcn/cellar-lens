import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../api";
import { errorText, useI18n } from "../i18n";
import { toRead } from "../lib/groups";
import type { Bottle, Cellar, Reply } from "../types";
import { Message } from "./ui";

/** Labels photographed now and read by Claude in a chat: one file goes out, another comes back. */
export function HandoffView({ cellar, onOpen, onChanged }: { cellar: Cellar; onOpen: (bottleId: number) => void; onChanged: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Reply | null>(null);
  const labels = toRead(cellar.bottles);
  const url = useMemo(() => file && URL.createObjectURL(file), [file]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  // A file made before the last photo would leave it behind.
  const contents = labels.map((l) => l.id).join();
  useEffect(() => setFile(null), [contents]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    setDone(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof SyntaxError || (e as ApiError).status === 422 ? t.errReply : errorText(t, e));
    } finally {
      setBusy(false);
    }
  };
  const place = (b: Bottle) => {
    const rack = cellar.racks.find((r) => r.id === b.rack_id);
    return rack ? t.slotName(rack.name, b.row! + 1, b.col! + 1) : t.unplaced;
  };
  // Phones only allow sharing right after a tap, so the file is made first.
  const shareable = file && navigator.canShare?.({ files: [file] });

  return (
    <section>
      <h2>{t.handoffPhotos(labels.length)}</h2>
      <p className="hint">{labels.length ? t.handoffWaiting : t.handoffNone}</p>
      <ul className="suggestions">
        {labels.map(({ id, bottles }) => (
          <li key={id} className="shop-row">
            <button className="shop-wine to-read" onClick={() => onOpen(bottles[0].id)}>
              <img src={api.readingUrl(id)} alt={t.labelPhoto} loading="lazy" />
              <span className="suggestion-name">
                <strong>{t.bottleCount(bottles.length)}</strong>
                <small>{place(bottles[0])}</small>
              </span>
            </button>
            <button disabled={busy} onClick={() => run(() => api.deleteReading(id).then(onChanged))}>{t.removePhoto}</button>
          </li>
        ))}
      </ul>

      <h2>{t.handoffSend}</h2>
      <p className="hint">{t.handoffSendHint}</p>
      {!file && <button className="primary" disabled={busy} onClick={() => run(async () => setFile(await api.exportReadings(lang)))}>{busy ? t.handoffMaking : t.handoffMake}</button>}
      {file && url && (
        <>
          {shareable && (
            <button className="primary" onClick={() => navigator.share({ files: [file] }).catch((e: Error) => e.name !== "AbortError" && setError(t.errShare))}>
              {t.handoffShare}
            </button>
          )}
          <a className={shareable ? "button" : "button primary"} href={url} download={file.name}>{t.handoffDownload}</a>
          <p className="hint">{t.handoffSay}</p>
        </>
      )}

      <h2>{t.handoffBack}</h2>
      <p className="hint">{t.handoffBackHint}</p>
      <label className={busy ? "button busy" : "button"}>
        {t.handoffImport}
        <input
          type="file"
          className="visually-hidden"
          disabled={busy}
          onChange={(e) => {
            const reply = e.target.files?.[0];
            e.target.value = "";
            if (reply) run(async () => {
              const result = await api.importReply(JSON.parse(await reply.text()));
              await onChanged();
              setDone(result);
            });
          }}
        />
      </label>
      {done && <p role="status"><strong>{t.handoffDone(done.bottles, done.added, done.completed)}</strong>{done.skipped > 0 && <small> {t.handoffSkipped(done.skipped)}</small>}</p>}
      {error && <Message>{error}</Message>}
    </section>
  );
}
