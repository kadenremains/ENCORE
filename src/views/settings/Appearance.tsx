import { Segmented, Toggle } from '../../ui/controls';
import { DEFAULT_PREFS, type Prefs, resetPrefs, setPrefs, usePrefs } from '../../lib/prefs';
import { ACCENTS, PALETTES } from '../../lib/looks';
import { Group, Row } from './parts';

/* Settings → Appearance. */

export function AppearanceTab() {
  const prefs = usePrefs();
  const changed = (['palette', 'accent', 'textSize', 'grain', 'motion', 'heroBg', 'heroBgStrength'] as const).some((k) => prefs[k] !== DEFAULT_PREFS[k]);
  return (
    <>
      <Group title="Palette" desc="Changes the app only. Your wrappeds keep their own themes.">
        <div className="palette-grid">
          {PALETTES.map((p) => (
            <button key={p.id} className={`palette-card ${prefs.palette === p.id ? 'on' : ''}`} onClick={() => setPrefs({ palette: p.id })} style={{ background: p.colors[0], color: p.colors[2] }}>
              <span className="palette-swatch" style={{ background: p.colors[1], borderColor: `${p.colors[2]}33` }}>
                <i style={{ background: p.colors[2] }} />
                <i style={{ background: ACCENTS.find((a) => a.id === prefs.accent)?.color, width: '40%' }} />
              </span>
              <span className="palette-name">{p.name}</span>
              <span className="palette-desc">{p.desc}</span>
            </button>
          ))}
        </div>
      </Group>
      <Group title="Accent" desc="Links, highlights, chart bars and the little labels above titles.">
        <div className="accent-row">
          {ACCENTS.map((a) => (
            <button key={a.id} className={`accent-dot ${prefs.accent === a.id ? 'on' : ''}`} onClick={() => setPrefs({ accent: a.id })} title={a.name} aria-label={a.name}>
              <i style={{ background: a.color }} />
              <span>{a.name}</span>
            </button>
          ))}
        </div>
      </Group>
      <Group title="Overview card" desc="The blurred picture behind your numbers at the top of Overview.">
        <Row label="Picture">
          <select className="select" value={prefs.heroBg} onChange={(e) => setPrefs({ heroBg: e.target.value as Prefs['heroBg'] })}>
            <option value="avatar">My Last.fm profile picture</option>
            <option value="artist">My #1 artist</option>
            <option value="album">My #1 album</option>
            <option value="mine">My picture (Settings → Images)</option>
            <option value="none">No picture</option>
          </select>
        </Row>
        {prefs.heroBg !== 'none' && (
          <Row label="Strength">
            <Segmented
              value={prefs.heroBgStrength}
              onChange={(v) => setPrefs({ heroBgStrength: v })}
              options={[
                { value: 'subtle', label: 'Subtle' },
                { value: 'medium', label: 'Medium' },
                { value: 'strong', label: 'Strong' },
              ]}
            />
          </Row>
        )}
      </Group>
      <Group title="Display">
        <Row label="Text size" hint="Scales the stats pages.">
          <Segmented
            value={prefs.textSize}
            onChange={(v) => setPrefs({ textSize: v })}
            options={[
              { value: 'small', label: 'Small' },
              { value: 'normal', label: 'Normal' },
              { value: 'large', label: 'Large' },
            ]}
          />
        </Row>
        <Row label="Film grain" hint="The subtle texture on cards and headers.">
          <Toggle value={prefs.grain} onChange={(v) => setPrefs({ grain: v })} label="" />
        </Row>
        <Row label="Animations" hint="Off: no transitions or motion (loading spinners still turn).">
          <Toggle value={prefs.motion} onChange={(v) => setPrefs({ motion: v })} label="" />
        </Row>
      </Group>
      {changed && (
        <button className="btn" onClick={() => resetPrefs(['palette', 'accent', 'textSize', 'grain', 'motion', 'heroBg', 'heroBgStrength'])}>
          Back to the original look
        </button>
      )}
    </>
  );
}
