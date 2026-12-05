import { useEditor } from './editorStore';
import { BlockInspector } from './inspector/BlockInspector';
import { ProjectInspector } from './inspector/ProjectInspector';

export function Inspector() {
  const project = useEditor((s) => s.project);
  const slideIdx = useEditor((s) => s.slideIdx);
  const selectedId = useEditor((s) => s.selectedId);
  if (!project) return null;
  const block = project.slides[slideIdx]?.blocks.find((b) => b.id === selectedId);
  return <div className="inspector">{block ? <BlockInspector key={block.id} block={block} project={project} /> : <ProjectInspector project={project} />}</div>;
}
