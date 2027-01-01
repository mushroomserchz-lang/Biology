import type {} from '@biology/shared';

declare module '@biology/shared' {
  export interface BranchSnapshotMeta {
    id: string;
    label: string;
    createdAt: string;
    tick: number;
    pinned: boolean;
    parentSnapshotId?: string | null;
    branchId?: string | null;
    generationIndex?: number;
    simTimeSeconds?: number;
    organismCount?: number;
    speciesCount?: number;
    worldId?: string;
    worldName?: string;
    isAuto?: boolean;
    sizeBytes?: number;
    zone?: 'normal' | 'special';
  }

  export interface BaseEdit {
    type: 'set-base' | 'replace-range' | 'insert' | 'delete' | 'append-cassette' | 'replace-homolog';
    chromosomeId: string;
    homologIndex?: number;
    position?: number;
    end?: number;
    value?: string;
    segment?: string;
  }
}
