export type ExecutorPlatform = 'Windows' | 'Mobile';

export type ExecutorStatus = 'working' | 'updating' | 'unsupported';

export interface ExecutorEntry {
  name: string;
  platform: ExecutorPlatform;
  platformsLabel: string;
  status: ExecutorStatus;
  unc: string;
  featured?: boolean;
}

/**
 * Only these 10 executors are listed as supported by Naero.
 */
export const EXECUTOR_LIST: ExecutorEntry[] = [
  {
    name: 'Delta',
    platform: 'Mobile',
    platformsLabel: 'Android · iOS',
    status: 'working',
    unc: 'Supported',
    featured: true,
  },
  {
    name: 'Arceus X Neo',
    platform: 'Mobile',
    platformsLabel: 'Android',
    status: 'working',
    unc: 'Supported',
    featured: true,
  },
  {
    name: 'Potassium',
    platform: 'Windows',
    platformsLabel: 'Windows PC',
    status: 'working',
    unc: 'Supported',
    featured: true,
  },
  {
    name: 'Synapse Z',
    platform: 'Windows',
    platformsLabel: 'Windows PC',
    status: 'working',
    unc: 'Supported',
    featured: true,
  },
  {
    name: 'Wave',
    platform: 'Windows',
    platformsLabel: 'Windows PC',
    status: 'working',
    unc: 'Supported',
  },
  {
    name: 'Codex',
    platform: 'Windows',
    platformsLabel: 'Windows PC',
    status: 'working',
    unc: 'Supported',
  },
  {
    name: 'Volt',
    platform: 'Windows',
    platformsLabel: 'Windows PC',
    status: 'working',
    unc: 'Supported',
  },
  {
    name: 'Velocity',
    platform: 'Windows',
    platformsLabel: 'Windows PC',
    status: 'working',
    unc: 'Supported',
  },
  {
    name: 'Xeno',
    platform: 'Windows',
    platformsLabel: 'Windows PC',
    status: 'working',
    unc: 'Supported',
  },
  {
    name: 'Solara',
    platform: 'Windows',
    platformsLabel: 'Windows PC',
    status: 'working',
    unc: 'Supported',
  },
];

export const CORE_SUPPORTED_EXECUTORS = EXECUTOR_LIST.map((e) => e.name);
