import type { Project } from '../../editor/model';
import { routePath } from '../../router';
import { plainName, sanitizeTierList } from '../../lib/tiers';
import { ItemPicture, shapeFor } from './tiles';

/** A tier list on the Create page: its rows in small, with the first few items in each. */
export function TierCard({ project, onDuplicate, onDelete }: { project: Project; onDuplicate: () => void; onDelete: () => void }) {
  const list = sanitizeTierList(project.tiers);
  if (!list) return null;
  const ranked = list.tiers.reduce((n, t) => n + t.items.length, 0);
  const total = ranked + list.pool.length;
  return (
    <div className="tier-card">
      <a className="tier-card-preview" href={routePath({ name: 'tiers', id: project.id })} aria-label={`Open ${plainName(project.name)}`}>
        {list.tiers.slice(0, 6).map((t) => (
          <span key={t.id} className="tier-card-row">
            <span className="tier-card-label" style={{ background: t.color }}>
              {t.label.slice(0, 3)}
            </span>
            {t.items.slice(0, 6).map((id) => (
              <ItemPicture key={id} it={list.items[id]} size={22} shape={shapeFor(list, list.items[id])} />
            ))}
          </span>
        ))}
      </a>
      <div className="project-name">{plainName(project.name)}</div>
      <div className="muted small">
        {ranked} of {total} ranked · {new Date(project.updated).toLocaleDateString()}
      </div>
      <div className="row tight">
        <button className="mini-btn" onClick={onDuplicate}>
          Duplicate
        </button>
        <button className="mini-btn danger" onClick={onDelete}>
          Delete
        </button>
      </div>
    </div>
  );
}
