import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "./api";
import { AddSheet } from "./components/AddSheet";
import { BottleSheet, UnknownBottleSheet } from "./components/BottleSheet";
import { CameraView } from "./components/CameraView";
import { CellarView, type Selection } from "./components/CellarView";
import { ChooseView } from "./components/ChooseView";
import { ListView, type Shown } from "./components/ListView";
import { MarkerPrint } from "./components/MarkerPrint";
import { WaitingSheet } from "./components/WaitingSheet";
import { RackSheet } from "./components/RackSheet";
import { Message, Sheet } from "./components/ui";
import { errorText, type Lang, useI18n } from "./i18n";
import { bestPicks, pageOf, picksAt, splitPast } from "./lib/guide";
import { isUnknown, nextUnknown, similarNeighbours } from "./lib/groups";
import { stockOf } from "./lib/stock";
import { applied, type Waiting } from "./lib/changes";
import { outbox } from "./lib/outbox";
import { usePrepared } from "./lib/prepare";
import { useUpdate } from "./lib/update";
import { useRecommendation } from "./lib/recommendation";
import type { Cellar, Rack, RecommendIn, Session, Slot } from "./types";

const TABS = ["cellar", "choose", "camera", "bottles"] as const;
type Tab = (typeof TABS)[number];
type Panel = { kind: "add"; slots: Slot[] } | { kind: "rack"; rack: Rack | null } | null;

const REFRESH_MS = 15_000;
/** Without a connection, look for it more often. */
const RETRY_MS = 5_000;
const NOTICE_MS = 9_000;

const NOTHING_ASKED: RecommendIn = { dish: "", colours: [], max_price: null, occasion: "everyday" };

export function App({ onLang }: { onLang: (lang: Lang) => void }) {
  const { t, lang } = useI18n();
  const [session, setSession] = useState<Session | null>(null);
  /** The cellar as the server last described it. */
  const [known, setKnown] = useState<Cellar | null>(null);
  /** Changes not in it yet, and among them those still in this phone. */
  const [changes, setChanges] = useState<{ shown: Waiting[]; waiting: Waiting[] }>({ shown: [], waiting: [] });
  useEffect(() => outbox.listen((shown, waiting) => setChanges({ shown, waiting })), []);
  const cellar = useMemo(() => known && applied(known, changes.shown), [known, changes.shown]);
  const [listing, setListing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [tab, setTab] = useState<Tab>("cellar");
  const [selection, setSelection] = useState<Selection | null>(null);
  /** The page of the Bottles tab, and the wine its map turns around. */
  const [listed, setListed] = useState<{ shown: Shown; wine: number | null }>({ shown: "inside", wine: null });
  const [panel, setPanel] = useState<Panel>(null);
  const [query, setQuery] = useState<RecommendIn>(NOTHING_ASKED);
  /** Which handful of suggestions is on screen. */
  const [page, setPage] = useState(0);
  /** Suggestions thought to be past their best, once asked for. */
  const [old, setOld] = useState(false);
  const [lit, setLit] = useState<"chosen" | "soon" | "past" | null>(null);
  /** The bottle the arrows brought us to, or null for the view of the whole cellar. */
  const [stop, setStop] = useState<number | null>(null);
  const [printing, setPrinting] = useState<Rack | null>(null);
  const [inset, setInset] = useState(0);
  const [whole, setWhole] = useState(true);
  /** Bottles picked by hand in the 3D view, or null outside of the selection mode. */
  const [picked, setPicked] = useState<Set<number> | null>(null);
  /** Set while going through the bottles to identify, one group after the other. */
  const [touring, setTouring] = useState(false);
  /** The rack we stand in front of, or null for the whole cellar. */
  const [facing, setFacing] = useState<number | null>(null);
  /** The cellar on screen: "" is the main one. */
  const [place, setPlace] = useState("");
  /** Wines being looked up on the web right now. */
  const [filling, setFilling] = useState<number[]>([]);
  const latest = useRef("");

  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const ready = usePrepared(known, !offline, lang);
  useUpdate(tab === "cellar" && !panel && !selection && !picked && !lit && !printing);

  const busy = useRef(false);
  const refresh = useCallback(async () => {
    try {
      let answer = await api.cellar();
      if (!answer.stale && outbox.todo().length && (await api.flush())) answer = await api.cellar();
      const { cellar: next, stale, settle } = answer;
      const text = JSON.stringify(next);
      if (text !== latest.current) {
        latest.current = text;
        setKnown(next);
      }
      settle();
      setOffline(stale);
    } catch (e) {
      if ((e as ApiError).status === 401) setSession((s) => s && { ...s, signed_in: false });
      else setOffline(true);
    }
  }, []);

  /** After a change. Without a signal there is nothing to fetch, and no reason to wait for it. */
  const changed = useCallback(async () => {
    if (api.reachable()) await refresh();
    else setOffline(true);
  }, [refresh]);

  // Keep trying: the server may be asleep, or the phone between two networks.
  useEffect(() => {
    if (session) return;
    const ask = () => api.session().then(setSession, () => setOffline(true));
    ask();
    const timer = setInterval(ask, RETRY_MS);
    window.addEventListener("online", ask);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", ask);
    };
  }, [session]);

  // Someone else may be adding bottles from another phone.
  const signedIn = session?.signed_in;
  useEffect(() => {
    if (!signedIn) return;
    const check = () => {
      // Slow answers must not pile up.
      if (document.visibilityState !== "visible" || busy.current) return;
      busy.current = true;
      refresh().finally(() => (busy.current = false));
    };
    check();
    const timer = setInterval(check, offline ? RETRY_MS : REFRESH_MS);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [signedIn, refresh, offline]);

  const group = useMemo(() => {
    const start = cellar?.bottles.find((b) => b.id === selection?.bottleId);
    return start && isUnknown(start) ? similarNeighbours(cellar!.bottles, start) : [];
  }, [cellar, selection]);
  

  const { result, error } = useRecommendation(tab === "choose" || lit === "chosen" ? query : null, cellar);
  const { fresh, past } = useMemo(() => {
    if (!cellar || !lit || (lit === "chosen" && !result)) return { fresh: null, past: [] };
    if (lit === "chosen") return splitPast(bestPicks(cellar, result!));
    return { fresh: picksAt(cellar, lit === "soon" ? "drink_soon" : "past"), past: [] };
  }, [cellar, lit, result]);
  const every = old && past.length ? past : fresh;
  const offer = useMemo(() => every && pageOf(every, page), [every, page]);
  const picks = offer?.shown ?? null;
  const chosen = useMemo(() => (lit === "chosen" && picks ? picks.map((p) => p.bottle.id) : []), [lit, picks]);

  const highlight = useMemo(() => {
    if (whole && group.length > 1) return new Set(group.map((b) => b.id));
    if (!lit || !cellar) return null;
    if (lit === "chosen") return chosen.length ? new Set(chosen) : null;
    const stage = lit === "soon" ? "drink_soon" : "past";
    const soon = new Set(cellar.wines.filter((w) => w.status === stage).map((w) => w.id));
    return new Set(cellar.bottles.filter((b) => !b.empty && b.wine_id !== null && soon.has(b.wine_id)).map((b) => b.id));
  }, [lit, chosen, cellar, group, whole]);

  // Go where the bottle is, when it is kept in another cellar.
  useEffect(() => {
    const placeOf = (rackId?: number | null) => cellar?.racks.find((r) => r.id === rackId)?.place;
    const lights = highlight ? cellar?.bottles.filter((b) => highlight.has(b.id)).map((b) => placeOf(b.rack_id)) : [];
    const wanted = selection?.slot ? placeOf(selection.slot.rack_id) : lights?.includes(place) ? place : lights?.[0];
    if (wanted === undefined || wanted === place) return;
    setPlace(wanted);
    setFacing(null);
    // Only when something new is selected or lit, or nobody could leave again.
  }, [selection, highlight]);

  if (session && !session.signed_in)
    return <SignIn onDone={() => api.session().then(setSession, () => setOffline(true))} />;
  if (!session || !cellar)
    return <p className="splash" role="status">{offline ? t.noServer : t.loading}</p>;
  if (printing) return <MarkerPrint rack={printing} onClose={() => setPrinting(null)} />;

  const bottle = cellar.bottles.find((b) => b.id === selection?.bottleId)
    // A bottle added without a signal gets another number once it is sent.
    ?? (selection?.bottleId && selection.bottleId < 0 && selection.slot
      ? cellar.bottles.find((b) => !b.opened_at && b.rack_id === selection.slot!.rack_id && b.row === selection.slot!.row && b.col === selection.slot!.col)
      : undefined);
  const refused = changes.waiting.filter((w) => w.refused !== undefined).length;
  const unsent = changes.waiting.length - refused;
  const wine = bottle && cellar.wines.find((w) => w.id === bottle.wine_id);
  const light = (what: "chosen" | "soon" | "past" | null) => {
    setLit(what);
    setStop(null);
    setPage(0);
    setOld(false);
    setFacing(null);
  };
  const leaveGuide = () => {
    light(null);
    setQuery({ ...query, dish: "" });
  };
  const go = (next: Tab) => {
    // Tapping the cellar while in the cellar is the way out people try first.
    if (next === tab && next === "cellar" && lit && !selection && !panel) leaveGuide();
    setTab(next);
    setSelection(null);
    setPanel(null);
    setTouring(false);
    setPicked(null);
  };
  /** Nobody remembers what they paid: look a new wine up in the background, and carry on. */
  const complete = (id: number) => {
    setFilling((all) => [...all, id]);
    api
      .valueWine(id)
      // No price found, or no network: the button in its sheet can try again.
      .catch(() => undefined)
      .then(refresh)
      .finally(() => setFilling((all) => all.filter((other) => other !== id)));
  };
  const dishes = lang === "fr" ? result?.dish_labels_fr : result?.dish_labels_en;
  const chosenGroup =
    whole && group.length ? group
    : bottle?.reading_id ? cellar.bottles.filter((b) => b.reading_id === bottle.reading_id)
    : bottle ? [bottle] : [];
  const next = touring && bottle ? nextUnknown(cellar, bottle) : null;
  const slotOf = (id: number): Selection => {
    const b = cellar.bottles.find((x) => x.id === id);
    const placed = b && b.rack_id !== null && !b.opened_at;
    return { bottleId: id, slot: placed ? { rack_id: b.rack_id!, row: b.row!, col: b.col! } : null };
  };
  const emptyRack = selection?.slot && !bottle && cellar.racks.find((r) => r.id === selection.slot!.rack_id);

  return (
    <div className="app">
      {offline && (
        <p className="offline" role="status">
          {unsent ? t.offlineShort : t.offline}{" "}
          {unsent > 0 && <button className="quiet" onClick={() => setListing(true)}>{t.toSend(unsent)}</button>}{" "}
          <button className="quiet" onClick={refresh}>{t.retry}</button>
        </p>
      )}
      {!offline && unsent > 0 && (
        <p className="offline" role="status">
          <button className="quiet" onClick={() => setListing(true)}>{t.toSend(unsent)}</button>
        </p>
      )}
      {refused > 0 && (
        <p className="offline" role="alert">
          <button className="quiet" onClick={() => setListing(true)}>{t.notTaken(refused)}</button>
        </p>
      )}
      <div className="stage" hidden={tab !== "cellar"}>
        <CellarView
          cellar={cellar}
          selection={tab === "cellar" ? selection : null}
          highlight={highlight}
          inset={inset}
          onSelect={setSelection}
          picked={picked}
          onPick={(next) => {
            setPicked(next);
            setLit(null);
          }}
          onIdentify={(ids) => {
            setPanel({ kind: "add", slots: ids.flatMap((id) => slotOf(id).slot ?? []) });
          }}
          onEmpty={(ids) => api.markEmpty(ids, true).then(changed).then(() => setPicked(new Set()), () => setOffline(true))}
          onHighlightSoon={() => light("soon")}
          onShowPast={() => light("past")}
          onShowLow={() => {
            setListed({ shown: "shop", wine: null });
            go("bottles");
          }}
          onShowToRead={() => {
            setListed({ shown: "claude", wine: null });
            go("bottles");
          }}
          onClearHighlight={leaveGuide}
          dish={query.dish}
          onDish={(dish) => {
            setQuery({ ...query, dish });
            light(dish.trim() ? "chosen" : null);
          }}
          guide={
            offer && picks && {
              picks,
              from: offer.from,
              total: every!.length,
              more: offer.more,
              past: old || offer.more ? 0 : past.length,
              old,
              onMore: () => {
                const toPast = !old && !offer.more && past.length > 0;
                setOld(toPast || (old && offer.more > 0));
                setPage(offer.more ? page + 1 : 0);
                setStop(null);
              },
              title: lit === "soon" ? t.drinkSoonCount(highlight?.size ?? 0) : lit === "past" ? t.pastCount(highlight?.size ?? 0) : dishes?.length ? t.forDish(dishes.join(", ")) : t.toDrinkFirst,
              note: lit === "past" || (old && past.length) ? t.pastHint : lit === "chosen" ? error || (result?.dish_understood === false ? t.dishUnknown : "") : "",
              at: stop === null || !picks.length ? null : Math.min(stop, picks.length - 1),
              onStep: (at) => {
                setStop(at);
                if (at === null || !picks[at]) return;
                setPlace(picks[at].place);
                setFacing(null);
              },
              onList: lit === "chosen" ? () => go("choose") : undefined,
            }
          }
          place={place}
          onPlace={(next) => {
            setPlace(next);
            setFacing(null);
          }}
          facing={facing}
          onFace={setFacing}
          onEditRack={(rack) => setPanel({ kind: "rack", rack })}
          onAddRack={() => setPanel({ kind: "rack", rack: null })}
        />
      </div>
      {tab === "choose" && (
        <ChooseView
          cellar={cellar}
          query={query}
          onQuery={(next) => {
            setQuery(next);
            setPage(0);
            setOld(false);
            setStop(null);
          }}
          onReset={query === NOTHING_ASKED ? undefined : () => {
            light(null);
            setQuery(NOTHING_ASKED);
          }}
          result={result}
          error={error}
          keepAbove={session.keep_above}
          onOpen={(id) => setSelection(slotOf(id))}
          onShow={(where) => {
            light("chosen");
            go(where);
          }}
        />
      )}
      {tab === "camera" && <CameraView cellar={cellar} chosen={chosen} onSelect={setSelection} />}
      {tab === "bottles" && (
        <ListView
          cellar={cellar}
          hasAi={session.ai}
          canValue={session.can_value}
          shown={listed.shown}
          onShown={(shown) => setListed({ shown, wine: null })}
          focus={cellar.wines.find((w) => w.id === listed.wine) ?? null}
          onFocus={(w) => setListed({ ...listed, wine: w?.id ?? null })}
          onOpen={(id) => setSelection(slotOf(id))}
          onChanged={changed}
          onLang={onLang}
          ready={ready}
        />
      )}

      {notice && (
        <div className="notice-bar" role="status">
          <p>{notice}</p>
          <button onClick={() => {
            setNotice("");
            setListed({ shown: "shop", wine: null });
            go("bottles");
          }}>{t.seeList}</button>
        </div>
      )}

      <nav aria-label="CellarLens">
        {TABS.slice(0, 2).map((name) => <TabButton key={name} name={name} current={tab} go={go} />)}
        <button className="add" aria-label={t.add} onClick={() => setPanel({ kind: "add", slots: [] })}>+</button>
        {TABS.slice(2).map((name) => <TabButton key={name} name={name} current={tab} go={go} />)}
      </nav>

      {!panel && bottle && wine && (
        <BottleSheet
          key={bottle.id}
          cellar={cellar}
          bottle={bottle}
          wine={wine}
          onClose={() => setSelection(null)}
          onChanged={changed}
          onHeight={setInset}
          canValue={session.can_value}
          hasAi={session.ai}
          onDrunk={() => {
            const { left } = stockOf(cellar).get(wine.id)!;
            // The cellar on screen is the one from before the bottle went.
            setNotice(t.drunkNotice([wine.producer || wine.name, wine.vintage].filter(Boolean).join(" "), Math.max(0, left - 1)));
          }}
          filling={filling.includes(wine.id)}
          left={cellar.bottles.filter(isUnknown).length}
          onNext={next ? () => setSelection(slotOf(next.id)) : undefined}
          onLocate={tab === "cellar" ? undefined : () => {
            light(null);
            setTab("cellar");
          }}
          onMap={() => {
            setListed({ shown: "map", wine: wine.id });
            go("bottles");
          }}
          onDish={(dish) => {
            setQuery({ ...NOTHING_ASKED, dish });
            light("chosen");
            go("cellar");
          }}
          onOther={(id) => setSelection(slotOf(id))}
        />
      )}
      {!panel && bottle && !wine && (
        <UnknownBottleSheet
          key={bottle.id}
          cellar={cellar}
          bottle={bottle}
          group={group}
          whole={whole}
          onWhole={setWhole}
          left={cellar.bottles.filter(isUnknown).length}
          onNext={next ? () => setSelection(slotOf(next.id)) : undefined}
          onPick={() => {
            setPicked(new Set(chosenGroup.map((b) => b.id)));
            setFacing(bottle.rack_id);
            setSelection(null);
          }}
          onClose={() => setSelection(null)}
          onChanged={changed}
          onIdentify={() => {
            setTouring(true);
            setPanel({ kind: "add", slots: chosenGroup.flatMap((b) => slotOf(b.id).slot ?? []) });
          }}
          onHeight={setInset}
        />
      )}
      {!panel && emptyRack && (
        <Sheet title={t.emptySlot} onClose={() => setSelection(null)} onHeight={setInset}>
          <p className="where">{t.slotName(emptyRack.name, selection.slot!.row + 1, selection.slot!.col + 1)}</p>
          <button className="primary" onClick={() => setPanel({ kind: "add", slots: [selection.slot!] })}>{t.addHere}</button>
        </Sheet>
      )}
      {panel?.kind === "add" && (
        <AddSheet
          cellar={cellar}
          hasAi={session.ai}
          initialSlots={panel.slots}
          onClose={() => setPanel(null)}
          onAdded={async (next, fresh) => {
            await changed();
            setPanel(null);
            // In register mode the view stays put, ready for the next bottles.
            if (picked) setPicked(new Set());
            else setSelection(next);
            if (fresh !== undefined && session.can_value) complete(fresh);
          }}
        />
      )}
      {listing && changes.waiting.length > 0 && (
        <WaitingSheet cellar={cellar} waiting={changes.waiting} onClose={() => setListing(false)} onRetry={changed} />
      )}
      {panel?.kind === "rack" && (
        <RackSheet
          cellar={cellar}
          rack={panel.rack}
          place={place}
          onClose={() => setPanel(null)}
          onChanged={changed}
          onPrint={setPrinting}
        />
      )}
    </div>
  );
}

function TabButton({ name, current, go }: { name: Tab; current: Tab; go: (tab: Tab) => void }) {
  const { t } = useI18n();
  return (
    <button aria-current={name === current ? "page" : undefined} onClick={() => go(name)}>
      {t[name]}
    </button>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await api.signIn(password);
      onDone();
    } catch (e) {
      setError((e as ApiError).status === 401 ? t.wrongPassword : errorText(t, e));
    }
  }
  return (
    <main className="signin">
      <form onSubmit={submit}>
        <h1>CellarLens</h1>
        <label className="field">
          <span>{t.password}</span>
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <Message>{error}</Message>}
        <button className="primary">{t.signIn}</button>
      </form>
    </main>
  );
}
