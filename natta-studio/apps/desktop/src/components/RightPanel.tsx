import { useApp, type RightPanel as P } from '../store/app';
import { PropertiesPanel } from './PropertiesPanel';
import { LayersPanel } from './LayersPanel';
import { AiPanel } from './AiPanel';
import { LibraryPanel } from './LibraryPanel';
import { JobPanel } from './JobPanel';

const TABS: Array<[P, string]> = [
  ['properties', 'คุณสมบัติ'],
  ['layers', 'เลเยอร์'],
  ['ai', 'AI'],
  ['library', 'คลัง'],
  ['job', 'งาน'],
];

export function RightPanel() {
  const panel = useApp((s) => s.rightPanel);
  const set = useApp((s) => s.setRightPanel);
  return (
    <aside className="right-panel">
      <nav className="panel-tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={panel === id ? 'on' : ''} onClick={() => set(id)}>
            {label}
          </button>
        ))}
      </nav>
      <div className="panel-body">
        {panel === 'properties' && <PropertiesPanel />}
        {panel === 'layers' && <LayersPanel />}
        {panel === 'ai' && <AiPanel />}
        {panel === 'library' && <LibraryPanel />}
        {panel === 'job' && <JobPanel />}
      </div>
    </aside>
  );
}
