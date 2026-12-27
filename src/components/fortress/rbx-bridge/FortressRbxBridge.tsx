import type { FortressSection } from '../../../types/naero';
import { RbxBridgeConfigPanel } from './RbxBridgeConfigPanel';
import { RbxBridgeEditorPanel } from './RbxBridgeEditorPanel';
import { RbxBridgeLogsPanel } from './RbxBridgeLogsPanel';
import { RbxBridgeMcpStudioPanel } from './RbxBridgeMcpStudioPanel';
import { RbxBridgeOverviewPanel } from './RbxBridgeOverviewPanel';
import { RbxBridgeSessionsPanel } from './RbxBridgeSessionsPanel';

export type RbxBridgeViewMode = 'overview' | 'mcp-studio' | 'editor' | 'sessions' | 'logs' | 'config';

interface FortressRbxBridgePanelProps {
  mode: RbxBridgeViewMode;
  onNavigateSection: (section: FortressSection) => void;
}

export function FortressRbxBridgePanel({ mode, onNavigateSection }: FortressRbxBridgePanelProps) {
  switch (mode) {
    case 'mcp-studio':
      return <RbxBridgeMcpStudioPanel onNavigateSection={onNavigateSection} />;
    case 'editor':
      return <RbxBridgeEditorPanel onNavigateSection={onNavigateSection} />;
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
