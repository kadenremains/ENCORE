import { useEffect, useRef, useState } from 'react';
import { entityKey } from '../lib/db';
import { currentImage, fileToDataUrl, getOverride, lookAgain, pictureReport, testPictureLinks, removeOverride, reportBroken, setOverride, urlToDataUrl, useImagesVersion, useWorkingPicture } from '../lib/images';
import { buildId } from '../lib/updates';
import type { EntityKind } from '../lib/types';
import { Field, Slider } from './controls';

export interface EntityRef {
  kind: EntityKind;
  name: string;
  artist: string;
}

/** A picture for one pick in one wrapped (an award nominee): saved there, unless it's made theirs everywhere. */
export interface PickPictureMode {
  pic?: { src: string; zoom: number; x: number; y: number };
  onSave: (pic: { src: string; zoom: number; x: number; y: number } | null) => void;
  /** no "use as their picture everywhere" (an uploaded item that isn't anyone's) */
  onlyHere?: boolean;
}

/** Modal for replacing / cropping the artwork of one artist, album or song. */
export function ImageEditor({ entity, onClose, forPick }: { entity: EntityRef; onClose: () => void; forPick?: PickPictureMode }) {
  useImagesVersion();
  const key = entityKey(entity.kind, entity.name, entity.artist);
  const existing = getOverride(key);
  const auto = currentImage(entity.kind, entity.name, entity.artist);
  const start = forPick?.pic ?? existing;
  const [src, setSrc] = useState<string>(start?.src ?? '');
  const [zoom, setZoom] = useState(start?.zoom ?? 1);
  const [x, setX] = useState(start?.x ?? 50);
  const [y, setY] = useState(start?.y ?? 50);
  // a pick's picture is for this wrapped only unless this is ticked
  const [everywhere, setEverywhere] = useState(false);
  const [url, setUrl] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [linkNote, setLinkNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [fetching, setFetching] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const shown = src || (auto && !auto.custom ? auto.src : '');
  const editingAuto = !src && !!shown;
  // a picture (a pasted link, most often) that doesn't load can't be saved
  const loads = !!useWorkingPicture(shown);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const takeFile = async (f: File) => {
    setSrc(await fileToDataUrl(f));
    setZoom(1);
    setX(50);
    setY(50);
  };

  /** A picture pasted into the link box: used like an upload. */
  const takePasted = async (f: Blob) => {
    try {
      await takeFile(f instanceof File ? f : new File([f], 'pasted', { type: f.type }));
      setUrl('');
      setLinkNote({ text: 'Pasted picture.' });
    } catch {
      setLinkNote({ text: "That picture couldn't be read. Try saving it and uploading it instead.", bad: true });
    }
  };

  /** The clipboard as a picture: an image itself, or a picture written out as a data: link. */
  const pastedImage = (data: DataTransfer): Blob | null => {
    const file = [...data.files].find((f) => f.type.startsWith('image/')) ?? [...data.items].find((i) => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile();
    if (file) return file;
    const text = data.getData('text').trim();
    const m = /^data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(text);
    if (!m) return null;
    try {
      return new Blob([Uint8Array.from(atob(m[2].replace(/\s/g, '')), (c) => c.charCodeAt(0))], { type: m[1] });
    } catch {
      return null;
    }
  };

  // drag on the preview to move the focal point
  const dragRef = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);

  const save = async () => {
    const finalSrc = src || shown;
    if (!finalSrc) return;
    if (forPick && !everywhere) {
      // only this pick in this wrapped (stored once, however many wrappeds or slides use the same picture)
      forPick.onSave({ src: finalSrc, zoom, x, y });
    } else {
      await setOverride({ key, src: finalSrc, zoom, x, y });
      forPick?.onSave(null); // the pick follows their picture again
    }
    onClose();
  };

  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="modal image-editor" onPointerDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="eyebrow">{entity.kind === 'track' ? 'Song' : entity.kind === 'album' ? 'Album' : 'Artist'} image</div>
            <h3>{entity.name}</h3>
            {entity.kind !== 'artist' && <div className="muted">{entity.artist}</div>}
          </div>
          <button className="icon-btn" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="image-editor-body">
          <div
            ref={previewRef}
            className={`crop-preview ${dragOver ? 'drag' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) takeFile(f);
            }}
            onPointerDown={(e) => {
              if (!shown) return;
              (e.target as Element).setPointerCapture(e.pointerId);
              dragRef.current = { sx: e.clientX, sy: e.clientY, x, y };
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              const el = previewRef.current;
              if (!d || !el) return;
              const k = 100 / (el.clientWidth * zoom);
              setX(Math.max(0, Math.min(100, d.x - (e.clientX - d.sx) * k)));
              setY(Math.max(0, Math.min(100, d.y - (e.clientY - d.sy) * k)));
            }}
            onPointerUp={() => (dragRef.current = null)}
          >
            {shown && loads ? (
              <img src={shown} alt="" draggable={false} onError={() => reportBroken(shown)} style={{ objectPosition: `${x}% ${y}%`, transform: `scale(${zoom})`, transformOrigin: `${x}% ${y}%` }} />
            ) : shown ? (
              <div className="crop-empty">
                That picture didn’t load
                <br />
                <span className="muted">try another link, or save it and upload it</span>
              </div>
            ) : (
              <div className="crop-empty">
                Drop an image here
                <br />
                <span className="muted">or use the buttons below</span>
              </div>
            )}
          </div>
          <div className="image-editor-side">
            <div className="row gap">
              <button className="btn primary" onClick={() => fileRef.current?.click()}>
                Upload image
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) takeFile(f);
                  e.target.value = '';
                }}
              />
            </div>
            <Field label="…or paste a picture, or its link">
              <div className="row gap">
                <input
                  className="text-input"
                  value={url}
                  placeholder="Paste a picture or https://…"
                  onChange={(e) => setUrl(e.target.value)}
                  onPaste={(e) => {
                    // a copied picture (not a link): use it like an upload
                    const pic = pastedImage(e.clipboardData);
                    if (!pic) return;
                    e.preventDefault();
                    void takePasted(pic);
                  }}
                />
                <button
                  className="btn"
                  disabled={!url || fetching}
                  onClick={async () => {
                    const link = url.trim();
                    if (!/^https?:\/\/[^\s]+$/i.test(link)) {
                      setLinkNote({ text: 'Paste a link that starts with https://', bad: true });
                      return;
                    }
                    setFetching(true);
                    setLinkNote(null);
                    // keep our own copy so exports + other devices don't depend on that website
                    const got = await urlToDataUrl(link);
                    setFetching(false);
                    if (got) {
                      setSrc(got.src);
                      setZoom(1);
                      setX(50);
                      setY(50);
                      setUrl('');
                      const small = Math.min(got.width, got.height);
                      setLinkNote(
                        small < 700
                          ? { text: `Saved, but it's only ${got.width}×${got.height}, so it may look soft in exports. On Google Images, open the picture and use “Copy image address” on the full-size version.`, bad: true }
                          : { text: `Saved a copy (${got.width}×${got.height}).` },
                      );
                    } else {
                      setSrc(link);
                      setUrl('');
                      setLinkNote({ text: "That site doesn't allow copying its pictures, so this may not show up in exports. Saving the picture and uploading it works every time.", bad: true });
                    }
                  }}
                >
                  {fetching ? '…' : 'Use'}
                </button>
              </div>
            </Field>
            {linkNote && <p className={`small ${linkNote.bad ? 'warn-text' : 'muted'}`}>{linkNote.text}</p>}
            {editingAuto && <p className="muted small">Adjusting the automatic image. Saving keeps your crop.</p>}
            <Field label="Zoom">
              <Slider value={zoom} min={1} max={4} step={0.01} onChange={setZoom} />
            </Field>
            <Field label="Horizontal focus">
              <Slider value={x} min={0} max={100} onChange={setX} suffix="%" />
            </Field>
            <Field label="Vertical focus">
              <Slider value={y} min={0} max={100} onChange={setY} suffix="%" />
            </Field>
            <p className="muted small">Tip: drag the image to reposition it.</p>
            {forPick && !forPick.onlyHere && (
              <label className="pick-everywhere">
                <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
                <span>
                  <b>Use as their picture everywhere</b>
                  <br />
                  <span className="muted small">Off: just this pick in this wrapped. On: {entity.kind === 'artist' ? 'their' : 'its'} picture across Encore, on all your devices.</span>
                </span>
              </label>
            )}
            <PictureReport entity={entity} />
            <div className="row gap end">
              {forPick?.pic && (
                <button
                  className="btn danger"
                  onClick={() => {
                    forPick.onSave(null);
                    onClose();
                  }}
                >
                  Use the usual picture
                </button>
              )}
              {!forPick && existing && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    await removeOverride(key);
                    onClose();
                  }}
                >
                  Reset to automatic
                </button>
              )}
              <button className="btn primary" onClick={save} disabled={!shown || !loads}>
                Save image
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Where this picture comes from (or why there's none), with a way to look again and to copy it. */
function PictureReport({ entity }: { entity: EntityRef }) {
  useImagesVersion();
  const [note, setNote] = useState('');
  const [tests, setTests] = useState<string[]>([]);
  const lines = [...pictureReport(entity.kind, entity.name, entity.artist), ...tests, `Encore build: ${buildId()}`];
  return (
    <details className="pic-report">
      <summary className="muted small">Where this picture comes from</summary>
      <ul className="small">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="row gap">
        <button
          className="btn small"
          onClick={async () => {
            setNote('Looking…');
            const url = await lookAgain(entity.kind, entity.name, entity.artist);
            setNote(url ? 'Found one.' : 'Nothing found.');
          }}
        >
          Look again
        </button>
        <button
          className="btn small"
          onClick={async () => {
            setNote('Testing…');
            setTests(await testPictureLinks(entity.kind, entity.name, entity.artist));
            setNote('Tested: the results are in the list.');
          }}
        >
          Test the link
        </button>
        <button
          className="btn small"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(lines.join('\n'));
              setNote('Copied: paste it to whoever is helping you.');
            } catch {
              setNote('Couldn’t copy: select the lines above instead.');
            }
          }}
        >
          Copy
        </button>
        {note && <span className="muted small">{note}</span>}
      </div>
    </details>
  );
}
