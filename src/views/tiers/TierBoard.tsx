import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useApp } from "../../store";
import { projectsDb } from "../../lib/picStore";
import { localChanged } from "../../lib/changes";
import { routePath } from "../../router";
import type { Project } from "../../editor/model";
import { Toggle } from "../../ui/controls";
import { deliverFiles, renderNodeToBlob, slugify } from "../../lib/export";
import type { Library } from "../../lib/library";
import {
  addTier,
  KIND_PLURAL,
  footerLine,
  headerLine,
  labelColor,
  autoTier,
  clearTier,
  deleteTier,
  editTier,
  moveItem,
  moveTier,
  placeOf,
  plainName,
  playsOf,
  removeItem,
  resetAll,
  sanitizeTierList,
  shownName,
  shufflePool,
  type TierItem,
  type TierList,
} from "../../lib/tiers";
import { useTierDrag, type DropSpot } from "./useTierDrag";
import { TILE_PX, Tile, labelSize } from "./tiles";
import { AddPanel } from "./AddPanel";
import { ItemSheet, TierMenu } from "./Sheets";
import { RankOne } from "./RankOne";
import { CustomizePanel } from "./CustomizePanel";

interface History {
  past: TierList[];
  now: TierList;
  future: TierList[];
  /** typing in one field is one step to undo, not one per letter */
  merge?: string;
}

const subtitleOf = (list: TierList, lib: Library | null) =>
  headerLine(list, lib?.n ? lib.ts[0] : undefined);

/** A tier's label cell width, on the board (a phone: narrower) and in the picture. */
const LABEL_W = { s: 72, m: 104, l: 150 };
const boardVars = (list: TierList, tile: number, labelScale: number) =>
  ({
    "--tile": `${tile}px`,
    "--label-w": `${Math.round(LABEL_W[list.labelWidth ?? "m"] * labelScale)}px`,
  }) as CSSProperties;
const boardClass = (list: TierList) => `tb-${list.board ?? "dark"}`;

/** A tier list on its own board: drag (or tap) items into rows, edit everything, export a picture. */
export function TierBoard({ id }: { id: string }) {
  const lib = useApp((s) => s.lib);
  const username = useApp((s) => s.user?.name ?? s.username);
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [hist, setHist] = useState<History | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [ranking, setRanking] = useState(false);
  const [custom, setCustom] = useState(false);
  const [exporting, setExporting] = useState(false);
  const savedAt = useRef(0);
  // smaller pictures on a phone
  const [narrow, setNarrow] = useState(
    () => matchMedia("(max-width: 640px)").matches,
  );
  useEffect(() => {
    const m = matchMedia("(max-width: 640px)");
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);

  // open it (and again when another device changed it, unless it was changed here since)
  useEffect(() => {
    let live = true;
    const load = (fresh: boolean) =>
      projectsDb.get(id).then((p) => {
        if (!live) return;
        const list = p?.tiers ? sanitizeTierList(p.tiers) : null;
        if (!p || !list) return setProject(null);
        if (!fresh && p.updated <= savedAt.current) return;
        savedAt.current = p.updated;
        setProject({ ...p, name: plainName(p.name) });
        setHist({ past: [], now: list, future: [] });
      });
    void load(true);
    const remote = () => void load(false);
    window.addEventListener("sw:remote-change", remote);
    return () => {
      live = false;
      window.removeEventListener("sw:remote-change", remote);
    };
  }, [id]);

  // saved a moment after each change
  const list = hist?.now;
  useEffect(() => {
    if (!project || !list || project.tiers === list) return;
    const t = setTimeout(() => {
      const updated = Date.now();
      savedAt.current = updated;
      const next = { ...project, tiers: list, updated };
      setProject(next);
      void projectsDb.put(next).then(() => localChanged());
    }, 350);
    return () => clearTimeout(t);
  }, [project, list]);

  const commit = useCallback((next: TierList, merge?: string) => {
    setHist((h) =>
      h
        ? {
            past:
              merge && h.merge === merge
                ? h.past
                : [...h.past.slice(-100), h.now],
            now: next,
            future: [],
            merge,
          }
        : h,
    );
  }, []);
  const undo = useCallback(
    () =>
      setHist((h) =>
        h?.past.length
          ? {
              past: h.past.slice(0, -1),
              now: h.past[h.past.length - 1],
              future: [h.now, ...h.future],
            }
          : h,
      ),
    [],
  );
  const redo = useCallback(
    () =>
      setHist((h) =>
        h?.future.length
          ? {
              past: [...h.past, h.now],
              now: h.future[0],
              future: h.future.slice(1),
            }
          : h,
      ),
    [],
  );

  const plays = useMemo(
    () => (lib && list ? playsOf(lib, list) : new Map<string, number>()),
    [lib, list],
  );

  const drop = (itemId: string, spot: DropSpot) => {
    if (!list) return;
    if (spot.to === "trash") {
      commit(removeItem(list, itemId));
      if (sel === itemId) setSel(null);
      return;
    }
    commit(moveItem(list, itemId, spot.to, spot.index));
  };
  const { drag, onTileDown, dragged } = useTierDrag(drop);

  // keys: undo / redo, and moving the selected item (1–9 a tier, 0 unranked, arrows, Delete)
  const modal = !!(editing || menu || adding || ranking || exporting);
  useEffect(() => {
    if (!list || modal) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.(
        "input, textarea, select, [contenteditable]",
      );
      if (typing) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (!sel || mod) return;
      const at = placeOf(list, sel);
      if (!at) return;
      const tiers = list.tiers;
      const ti = tiers.findIndex((t) => t.id === at);
      const ids = at === "pool" ? list.pool : tiers[ti].items;
      const pos = ids.indexOf(sel);
      let next: TierList | null = null;
      if (/^[1-9]$/.test(e.key) && tiers[Number(e.key) - 1])
        next = moveItem(list, sel, tiers[Number(e.key) - 1].id);
      else if (e.key === "0" || e.key.toLowerCase() === "u")
        next = moveItem(list, sel, "pool");
      else if (e.key === "ArrowLeft" && pos > 0)
        next = moveItem(list, sel, at, pos - 1);
      else if (e.key === "ArrowRight" && pos < ids.length - 1)
        next = moveItem(list, sel, at, pos + 1);
      else if (e.key === "ArrowUp")
        next =
          at === "pool"
            ? tiers.length
              ? moveItem(list, sel, tiers[tiers.length - 1].id)
              : null
            : ti > 0
              ? moveItem(list, sel, tiers[ti - 1].id)
              : null;
      else if (e.key === "ArrowDown")
        next =
          at === "pool"
            ? null
            : ti < tiers.length - 1
              ? moveItem(list, sel, tiers[ti + 1].id)
              : moveItem(list, sel, "pool");
      else if (e.key === "Delete" || e.key === "Backspace") {
        next = removeItem(list, sel);
        setSel(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        setEditing(sel);
        return;
      } else if (e.key === "Escape") {
        setSel(null);
        return;
      } else return;
      e.preventDefault();
      if (next && next !== list) commit(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [list, sel, modal, commit, undo, redo]);

  if (!project || !hist || !list) {
    if (project === null)
      return (
        <div className="page">
          <p className="empty">This tier list isn’t here any more.</p>
          <a className="more" href={routePath({ name: "create" })}>
            Back to Create
          </a>
        </div>
      );
    return <div className="page muted">Opening…</div>;
  }

  const name = project.name;
  const setName = (n: string) => {
    setProject({ ...project, name: n });
    // (saved with the next change, or now)
    const updated = Date.now();
    savedAt.current = updated;
    void projectsDb
      .put({ ...project, name: n, tiers: list, updated })
      .then(() => localChanged());
  };
  const selItem = sel ? list.items[sel] : undefined;
  const tilePx = Math.round(TILE_PX[list.size] * (narrow ? 0.72 : 1));
  const ranked = list.tiers.reduce((n, t) => n + t.items.length, 0);
  const total = ranked + list.pool.length;

  /** One zone's tiles, with a gap where a dragged item would land. */
  const tiles = (zone: string, ids: string[]) => {
    const out: ReactNode[] = [];
    const over = drag?.over?.to === zone ? drag.over.index : -1;
    let n = 0;
    for (const itemId of ids) {
      const it = list.items[itemId];
      if (!it) continue;
      const isDragged = drag?.id === itemId;
      if (!isDragged) {
        if (n === over)
          out.push(
            <span
              key="marker"
              className="tier-marker"
              style={{ height: tilePx }}
            />,
          );
        n++;
      }
      out.push(
        <button
          key={itemId}
          type="button"
          data-tile={itemId}
          className={`tier-tile ${sel === itemId ? "on" : ""} ${isDragged ? "lifted" : ""}`}
          title={`${shownName(it)}${it.kind !== "artist" && it.artist ? ` · ${it.artist}` : ""}`}
          onPointerDown={(e) => onTileDown(e, itemId)}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            if (dragged.current) return;
            setSel(sel === itemId ? null : itemId);
          }}
          onDoubleClick={() => setEditing(itemId)}
        >
          <Tile it={it} list={list} plays={plays.get(itemId)} size={tilePx} />
        </button>,
      );
    }
    if (over >= n)
      out.push(
        <span
          key="marker"
          className="tier-marker"
          style={{ height: tilePx }}
        />,
      );
    return out;
  };
  // with an item selected, tapping a row puts it there
  const place = (zone: string) => {
    if (!sel || dragged.current) return;
    commit(moveItem(list, sel, zone));
  };

  return (
    <div
      className="page tier-page"
      style={boardVars(list, tilePx, narrow ? 0.66 : 1)}
    >
      <a className="back" href={routePath({ name: "create" })}>
        ← Create
      </a>
      <div className="tier-layout">
        <div className="tier-main">
          <div className="tier-head">
            <input
              className="tier-title"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="Tier list name"
              maxLength={120}
            />
            {subtitleOf(list, lib) && (
              <div className="tier-sub">{subtitleOf(list, lib)}</div>
            )}
          </div>

          <div
            className="tier-toolbar"
            role="toolbar"
            aria-label="Tier list tools"
          >
            <button
              className="icon-btn"
              onClick={undo}
              disabled={!hist.past.length}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              ↶
            </button>
            <button
              className="icon-btn"
              onClick={redo}
              disabled={!hist.future.length}
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
            >
              ↷
            </button>
            <span className="tier-tool-gap" />
            <button
              className="btn small primary"
              onClick={() => setAdding(true)}
            >
              + Add
            </button>
            <button
              className="btn small"
              onClick={() => setRanking(true)}
              disabled={!list.pool.length || !list.tiers.length}
            >
              Rank one at a time
            </button>
            <button
              className="btn small"
              disabled={!total || !list.tiers.length}
              onClick={() => {
                if (
                  ranked &&
                  !confirm(
                    "Place everything by your plays? (Undo puts it back.)",
                  )
                )
                  return;
                commit(autoTier(list, plays));
              }}
              title="Every item placed by its plays in the list’s time range: a starting point to move around"
            >
              Auto-tier by plays
            </button>
            <MoreMenu
              items={[
                {
                  label: "Shuffle unranked",
                  disabled: list.pool.length < 2,
                  run: () => commit(shufflePool(list)),
                },
                {
                  label: "All back to unranked",
                  disabled: !ranked,
                  run: () => commit(resetAll(list)),
                },
                {
                  label: "+ Add a row",
                  run: () => commit(addTier(list, list.tiers.length)),
                },
              ]}
            />
            <span className="tier-tool-gap" />
            <button
              className={`btn small tier-customize-btn ${custom ? "on" : ""}`}
              aria-expanded={custom}
              onClick={() => setCustom(!custom)}
            >
              Customize ▾
            </button>
            <button
              className="btn small primary"
              onClick={() => setExporting(true)}
            >
              Export picture
            </button>
            <span className="muted small tier-count">
              {ranked} of {total} ranked
            </span>
          </div>

          {custom && (
            <div className="tier-side-inline">
              <CustomizePanel list={list} commit={commit} />
            </div>
          )}

          <div className={`tier-board ${boardClass(list)}`}>
            {list.tiers.map((t, i) => (
              <div
                key={t.id}
                className={`tier-row ${sel ? "placing" : ""}`}
                data-drop={t.id}
                onClick={() => place(t.id)}
              >
                <button
                  type="button"
                  className="tier-label"
                  style={{
                    background: t.color,
                    color: labelColor(t),
                    fontSize: labelSize(t.label, narrow ? 22 : 30),
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (sel) place(t.id);
                    else setMenu(t.id);
                  }}
                  title={sel ? `Put it in ${t.label}` : "Edit this tier"}
                  aria-label={
                    sel
                      ? `Put it in ${t.label || `tier ${i + 1}`}`
                      : `Edit tier ${t.label || i + 1}`
                  }
                >
                  <span>{t.label}</span>
                </button>
                <div className="tier-items">{tiles(t.id, t.items)}</div>
                <button
                  type="button"
                  className="tier-row-edit"
                  onClick={(e) => (e.stopPropagation(), setMenu(t.id))}
                  aria-label={`Edit tier ${t.label || i + 1}`}
                  title="Edit this tier"
                >
                  ⋮
                </button>
              </div>
            ))}
            <button
              type="button"
              className="tier-add-row"
              onClick={() => commit(addTier(list, list.tiers.length))}
            >
              + Add a row
            </button>
          </div>

          <section
            className={`tier-pool ${boardClass(list)} ${sel ? "placing" : ""}`}
            data-drop="pool"
            onClick={() => place("pool")}
          >
            <div className="tier-pool-head">
              <span>
                Unranked <span className="muted">· {list.pool.length}</span>
              </span>
              <span className="muted small">
                {matchMedia("(pointer: coarse)").matches
                  ? "Tap an item, then a row. Hold and drag to move."
                  : "Drag into a row, or click an item then a row (keys 1–9)."}
              </span>
            </div>
            <div className="tier-items">
              {tiles("pool", list.pool)}
              {!list.pool.length && !drag && (
                <button
                  type="button"
                  className="tier-empty-add"
                  onClick={(e) => (e.stopPropagation(), setAdding(true))}
                >
                  {total
                    ? "Everything’s ranked. + Add more"
                    : "+ Add songs, albums, artists or pictures"}
                </button>
              )}
            </div>
          </section>
        </div>
        <aside className="tier-side" aria-label="Customize">
          <div className="tier-side-head">Customize</div>
          <CustomizePanel list={list} commit={commit} />
        </aside>
      </div>

      {drag && (
        <>
          <div
            className={`tier-trash ${drag.over?.to === "trash" ? "over" : ""}`}
            data-drop="trash"
          >
            Drop here to remove
          </div>
          <div
            className="tier-ghost"
            style={{
              left: drag.x - drag.offX,
              top: drag.y - drag.offY,
              width: drag.w,
            }}
          >
            {list.items[drag.id] && (
              <Tile
                it={list.items[drag.id]}
                list={list}
                plays={plays.get(drag.id)}
                size={tilePx}
              />
            )}
          </div>
        </>
      )}

      {selItem && !modal && !drag && (
        <ActionBar
          it={selItem}
          list={list}
          onPlace={(to) => commit(moveItem(list, selItem.id, to))}
          onEdit={() => setEditing(selItem.id)}
          onRemove={() => {
            commit(removeItem(list, selItem.id));
            setSel(null);
          }}
          onClose={() => setSel(null)}
        />
      )}

      {editing && list.items[editing] && (
        <ItemSheet
          it={list.items[editing]}
          list={list}
          plays={plays.get(editing)}
          onChange={(patch, merge) => {
            const it = { ...list.items[editing], ...patch };
            for (const k of Object.keys(patch) as (keyof TierItem)[])
              if (patch[k] === undefined) delete it[k];
            commit({ ...list, items: { ...list.items, [editing]: it } }, merge);
          }}
          onRemove={() => {
            commit(removeItem(list, editing));
            setSel(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {menu &&
        (() => {
          const i = list.tiers.findIndex((t) => t.id === menu);
          if (i < 0) return null;
          return (
            <TierMenu
              tier={list.tiers[i]}
              first={i === 0}
              last={i === list.tiers.length - 1}
              onChange={(patch, merge) =>
                commit(editTier(list, menu, patch), merge)
              }
              onMove={(by) => commit(moveTier(list, menu, by))}
              onAdd={(where) => {
                const next = addTier(list, where === "above" ? i : i + 1);
                commit(next);
                setMenu(next.tiers[where === "above" ? i : i + 1].id);
              }}
              onClear={() => commit(clearTier(list, menu))}
              onDelete={() => commit(deleteTier(list, menu))}
              onClose={() => setMenu(null)}
            />
          );
        })()}
      {adding && (
        <AddPanel
          list={list}
          onAdd={(next) => commit(next)}
          onClose={() => setAdding(false)}
        />
      )}
      {ranking && (
        <RankOne
          list={list}
          plays={plays}
          commit={commit}
          undo={undo}
          canUndo={!!hist.past.length}
          onClose={() => setRanking(false)}
        />
      )}
      {exporting && lib && (
        <ExportDialog
          list={list}
          name={name}
          lib={lib}
          username={username}
          plays={plays}
          commit={commit}
          onClose={() => setExporting(false)}
        />
      )}
    </div>
  );
}

/* ---------------- selected item ---------------- */

function ActionBar({
  it,
  list,
  onPlace,
  onEdit,
  onRemove,
  onClose,
}: {
  it: TierItem;
  list: TierList;
  onPlace: (to: string) => void;
  onEdit: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const at = placeOf(list, it.id);
  return (
    <div
      className="tier-actbar"
      role="toolbar"
      aria-label={`Move ${shownName(it)}`}
    >
      <span className="tier-actbar-name">{shownName(it)}</span>
      <div className="tier-actbar-places">
        {list.tiers.map((t, i) => (
          <button
            key={t.id}
            className={`tier-place ${at === t.id ? "here" : ""}`}
            style={{ background: t.color }}
            onClick={() => onPlace(t.id)}
            title={`${t.label} (${i + 1})`}
          >
            {t.label.slice(0, 6) || i + 1}
          </button>
        ))}
        <button
          className={`tier-place pool ${at === "pool" ? "here" : ""}`}
          onClick={() => onPlace("pool")}
          title="Unranked (0)"
        >
          Unranked
        </button>
      </div>
      <div className="tier-actbar-tools">
        <button className="mini-btn" onClick={onEdit}>
          Edit
        </button>
        <button className="mini-btn danger" onClick={onRemove}>
          Remove
        </button>
        <button className="icon-btn" onClick={onClose} aria-label="Done">
          ✕
        </button>
      </div>
    </div>
  );
}

/* ---------------- more ---------------- */

function MoreMenu({
  items,
}: {
  items: { label: string; disabled?: boolean; run: () => void }[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) =>
      !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="tier-more" ref={ref}>
      <button
        className={`btn small ${open ? "on" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        More ▾
      </button>
      {open && (
        <div className="tier-more-menu" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                setOpen(false);
                it.run();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- export ---------------- */

const EXPORT_W = 1200;

/** The tier list as a picture: its name and subtitle, every row, and (if asked) what's unranked. */
export const TierPicture = forwardRef<
  HTMLDivElement,
  {
    list: TierList;
    name: string;
    subtitle: string;
    plays: Map<string, number>;
    username?: string;
  }
>(function TierPicture(
  { list, name, subtitle, plays, username },
  ref,
) {
  const scale = 1.3;
  const footer = footerLine(list, username);
  const tile = (itemId: string) => {
    const it = list.items[itemId];
    return it ? (
      <span key={itemId} className="tier-tile static">
        <Tile it={it} list={list} plays={plays.get(itemId)} scale={scale} />
      </span>
    ) : null;
  };
  return (
    <div
      ref={ref}
      className={`tier-export ${boardClass(list)}`}
      style={{
        width: EXPORT_W,
        ...boardVars(list, TILE_PX[list.size] * scale, 1.45),
      }}
    >
      {(list.showTitle !== false || !!subtitle) && (
        <div className="tier-export-head">
          {list.showTitle !== false && (
            <div className="tier-export-title">{name}</div>
          )}
          {subtitle && <div className="tier-export-sub">{subtitle}</div>}
        </div>
      )}
      <div className={`tier-board static ${boardClass(list)}`}>
        {list.tiers.map((t) => (
          <div key={t.id} className="tier-row">
            <div
              className="tier-label"
              style={{
                background: t.color,
                color: labelColor(t),
                fontSize: labelSize(t.label, 40),
              }}
            >
              <span>{t.label}</span>
            </div>
            <div className="tier-items">{t.items.map(tile)}</div>
          </div>
        ))}
      </div>
      {list.showPool && !!list.pool.length && (
        <div className={`tier-pool static ${boardClass(list)}`}>
          <div className="tier-pool-head">Unranked</div>
          <div className="tier-items">{list.pool.map(tile)}</div>
        </div>
      )}
      {footer && <div className="tier-export-foot">{footer}</div>}
    </div>
  );
});

/** The picture as it'll come out, scaled down to fit (it's this same one that gets exported, full size). */
function LivePicture({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 0.4, height: 0 });
  useEffect(() => {
    const measure = () => {
      if (!box.current || !inner.current) return;
      // all of it, so what's at the bottom shows too: a tall one gets smaller
      const height = inner.current.offsetHeight;
      const scale = Math.min(
        box.current.clientWidth / EXPORT_W,
        (window.innerHeight * 0.4) / Math.max(1, height),
      );
      setFit({ scale, height: height * scale });
    };
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    if (inner.current) ro.observe(inner.current);
    measure();
    return () => ro.disconnect();
  }, []);
  return (
    <div className="tier-export-live" role="img" aria-label="Preview">
      <div ref={box} style={{ height: fit.height, overflow: "hidden" }}>
        <div
          ref={inner}
          inert
          style={{
            width: EXPORT_W,
            transform: `scale(${fit.scale})`,
            transformOrigin: "0 0",
            marginLeft: `calc((100% - ${EXPORT_W * fit.scale}px) / 2)`,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

function ExportDialog({
  list,
  name,
  lib,
  username,
  plays,
  commit,
  onClose,
}: {
  list: TierList;
  name: string;
  lib: Library;
  commit: (next: TierList, merge?: string) => void;
  username: string;
  plays: Map<string, number>;
  onClose: () => void;
}) {
  const set = (patch: Partial<TierList>, merge?: string) =>
    commit({ ...list, ...patch }, merge);
  const [busy, setBusy] = useState<string | null>(null);
  const [file, setFile] = useState<{ url: string; file: File } | null>(null);
  const node = useRef<HTMLDivElement>(null);
  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file.url);
    },
    [file],
  );
  const run = async () => {
    setBusy("Making the picture…");
    try {
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      const el = node.current;
      if (!el) throw new Error("render failed");
      const blob = await renderNodeToBlob(el, EXPORT_W, el.offsetHeight, 2);
      const f = new File([blob], `${slugify(name) || "tier-list"}.png`, {
        type: "image/png",
      });
      setFile({ url: URL.createObjectURL(f), file: f });
      setBusy(null);
    } catch (e) {
      setBusy(`Export failed: ${(e as Error).message}`);
    }
  };
  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div
        className="modal tier-export-modal"
        onPointerDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Export picture"
      >
        <div className="modal-head">
          <h3>Export picture</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {!file ? (
          <>
            <LivePicture>
              <TierPicture
                ref={node}
                list={list}
                name={name}
                subtitle={subtitleOf(list, lib)}
                plays={plays}
                username={username}
              />
            </LivePicture>
            <div className="field-label">On the picture</div>
            <div className="tier-export-opts">
              <Toggle
                value={list.showTitle !== false}
                onChange={(v) => set({ showTitle: v ? undefined : false })}
                label="Title"
              />
              <Toggle
                value={list.showRange !== false}
                onChange={(v) => set({ showRange: v ? undefined : false })}
                label="Time range"
              />
              {username && (
                <Toggle
                  value={list.showUser !== false}
                  onChange={(v) => set({ showUser: v ? undefined : false })}
                  label={`Last.fm username (${username})`}
                />
              )}
              <Toggle
                value={list.showMadeWith !== false}
                onChange={(v) => set({ showMadeWith: v ? undefined : false })}
                label="“made with Encore”"
              />
              {!!list.pool.length && (
                <Toggle
                  value={!!list.showPool}
                  onChange={(v) => set({ showPool: v || undefined })}
                  label={`Unranked (${list.pool.length})`}
                />
              )}
              <Toggle
                value={list.showDesc !== false}
                onChange={(v) => set({ showDesc: v ? undefined : false })}
                label="Description"
              />
            </div>
            {list.showDesc !== false && (
              <input
                className="text-input tier-export-desc"
                value={list.subtitle ?? ""}
                placeholder={KIND_PLURAL[list.kind]}
                onChange={(e) =>
                  set({ subtitle: e.target.value || undefined }, "subtitle")
                }
                aria-label="Description"
                maxLength={160}
              />
            )}
            <div className="row gap">
              <button
                className="btn primary"
                onClick={run}
                disabled={!!busy && !busy.startsWith("Export failed")}
              >
                Make the picture
              </button>
            </div>
          </>
        ) : (
          <>
            <img
              className="tier-export-preview"
              src={file.url}
              alt="Your tier list"
            />
            <div className="row gap wrap">
              <button className="btn" onClick={() => setFile(null)}>
                Back
              </button>
              <button
                className="btn primary"
                onClick={() => deliverFiles([file.file])}
              >
                {matchMedia("(pointer: coarse)").matches
                  ? "Share / Save"
                  : "Download PNG"}
              </button>
            </div>
          </>
        )}
        {busy && (
          <p
            className={`small ${busy.startsWith("Export failed") ? "error" : "muted"}`}
          >
            {busy}
          </p>
        )}
      </div>
    </div>
  );
}
