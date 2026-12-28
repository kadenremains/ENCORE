import { projectsDb } from '../lib/picStore';
import { useEditor } from './editorStore';
import { DEFAULT_WATERMARK, type Watermark } from './model';

/** The watermark's part of the wrapped's settings (to scroll to). */
export const WATERMARK_SECTION = 'watermark-settings';

/**
 * Turn the open wrapped's watermark on: as it was set up here before, or else like the one on your
 * latest wrapped that has one, so a logo and handle are only set up once.
 */
export async function turnOnWatermark() {
  const { project, update } = useEditor.getState();
  if (!project || project.watermark?.on) return;
  let from: Watermark | undefined = project.watermark;
  if (!from) from = (await projectsDb.newestFirst().catch(() => [])).find((p) => p.id !== project.id && p.watermark)?.watermark;
  if (useEditor.getState().project?.id !== project.id) return; // left meanwhile
  update((p) => void (p.watermark = { ...DEFAULT_WATERMARK, ...from, on: true }));
}
