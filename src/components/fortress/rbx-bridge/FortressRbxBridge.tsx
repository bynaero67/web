import type { FortressSection } from '../../../types/naero';
import { RbxBridgeConfigPanel } from './RbxBridgeConfigPanel';
import { RbxBridgeLogsPanel } from './RbxBridgeLogsPanel';
import { RbxBridgeOverviewPanel } from './RbxBridgeOverviewPanel';
import { RbxBridgeSessionsPanel } from './RbxBridgeSessionsPanel';

export type RbxBridgeViewMode = 'overview' | 'sessions' | 'logs' | 'config';

interface FortressRbxBridgePanelProps {
  mode: RbxBridgeViewMode;
  onNavigateSection: (section: FortressSection) => void;
}

export function FortressRbxBridgePanel({ mode, onNavigateSection }: FortressRbxBridgePanelProps) {
  switch (mode) {
    case 'sessions':
      return <RbxBridgeSessionsPanel />;
    case 'logs':
      return <RbxBridgeLogsPanel />;
    case 'config':
      return <RbxBridgeConfigPanel />;
    default:
      return <RbxBridgeOverviewPanel onNavigateSection={onNavigateSection} />;
  }
}
