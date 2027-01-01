import type { ComponentType } from 'react';
import type { DockPanelId, ModalKind } from '../contracts';
import { ViewportControlPanel } from './panels/ViewportControlPanel';
import OrganismsPanel from './panels/OrganismsPanel';
import LineagePanel from './panels/LineagePanel';
import GeneSummaryPanel from './panels/GeneSummaryPanel';
import BaseEditorPanel from './panels/BaseEditorPanel';
import MacroEditorPanel from './panels/MacroEditorPanel';
import EpigeneticsPanel from './panels/EpigeneticsPanel';
import BrainPanel from './panels/BrainPanel';
import BodyBlueprintPanel from './panels/BodyBlueprintPanel';
import IncubatorPanel from './panels/IncubatorPanel';
import GachaPanel from './panels/GachaPanel';
import CardsPanel from './panels/CardsPanel';
import GeneWorkshopPanel from './panels/GeneWorkshopPanel';
import PhylogenyPanel from './panels/PhylogenyPanel';
import CodexPanel from './panels/CodexPanel';
import TimelinePanel from './panels/TimelinePanel';
import MarketPanel from './panels/MarketPanel';
import LeaderboardPanel from './panels/LeaderboardPanel';
import EnvironmentPanel from './panels/EnvironmentPanel';
import PresetsPanel from './panels/PresetsPanel';
import CloudPanel from './panels/CloudPanel';
import BiocodePanel from './panels/BiocodePanel';
import DisastersPanel from './panels/DisastersPanel';
import HelpPanel from './panels/HelpPanel';

export const PANEL_COMPONENTS: Record<DockPanelId, ComponentType> = {
  viewport: ViewportControlPanel,
  organisms: OrganismsPanel,
  lineage: LineagePanel,
  geneSummary: GeneSummaryPanel,
  baseEditor: BaseEditorPanel,
  macroEditor: MacroEditorPanel,
  epigenetics: EpigeneticsPanel,
  brain: BrainPanel,
  bodyBlueprint: BodyBlueprintPanel,
  incubator: IncubatorPanel,
  gacha: GachaPanel,
  cards: CardsPanel,
  geneWorkshop: GeneWorkshopPanel,
  phylogeny: PhylogenyPanel,
  codex: CodexPanel,
  timeline: TimelinePanel,
  market: MarketPanel,
  leaderboard: LeaderboardPanel,
  environment: EnvironmentPanel,
  presets: PresetsPanel,
  cloud: CloudPanel,
  biocode: BiocodePanel,
  disasters: DisastersPanel,
  help: HelpPanel
};

export const MODAL_PANEL_MAP: Partial<Record<Exclude<ModalKind, null>, DockPanelId>> = {
  'import-export': 'biocode',
  market: 'market',
  leaderboard: 'leaderboard',
  cloud: 'cloud',
  help: 'help',
  phylogeny: 'phylogeny',
  codex: 'codex',
  'gene-workshop': 'geneWorkshop',
  'custom-rules': 'geneWorkshop',
  presets: 'presets'
};
