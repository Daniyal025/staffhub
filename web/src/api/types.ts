import type { components } from './schema';

type Schemas = components['schemas'];

export type Session = Schemas['Session'];
export type PublicUser = Schemas['PublicUser'];
export type Organization = Schemas['Organization'];
export type SandboxSession = Schemas['SandboxSession'];
export type Problem = Schemas['Problem'];
