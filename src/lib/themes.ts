// Colour family for each part of the hub. The classes are in globals.css (section 1).
//   brand    red and charcoal: home, team, sites, the Onside portal
//   people   blue: people, recruitment, contracts, leave, central record
//   pulse    green
//   rota     raspberry
//   finance  purple: franchises, payroll, profit share

export type Theme = 'brand' | 'people' | 'pulse' | 'rota' | 'finance';

export const sectionTheme = {
  home: 'brand',
  team: 'brand',
  sites: 'brand',
  people: 'people',
  recruitment: 'people',
  documents: 'people',
  leave: 'people',
  'central-record': 'people',
  zinc: 'people',
  observations: 'people',
  pulse: 'pulse',
  rota: 'rota',
  payroll: 'finance',
  'profit-share': 'finance',
  franchise: 'finance',
} as const satisfies Record<string, Theme>;

export type Section = keyof typeof sectionTheme;

// Which group each section sits in, for the toolbar and the home overview.
export type Group = 'Your team' | 'Operations' | 'Finance' | 'Settings';

export const sectionGroup = {
  home: null,
  team: 'Settings',
  sites: 'Settings',
  people: 'Your team',
  recruitment: 'Your team',
  documents: 'Your team',
  leave: 'Your team',
  'central-record': 'Your team',
  zinc: 'Your team',
  observations: 'Your team',
  pulse: 'Operations',
  rota: 'Operations',
  payroll: 'Finance',
  'profit-share': 'Finance',
  franchise: 'Finance',
} as const satisfies Record<Section, Group | null>;

// Address names for each group's own page of tiles: /club?group=finance
export const groupSlug = { 'Your team': 'team', Operations: 'operations', Finance: 'finance', Settings: 'settings' } as const satisfies Record<Group, string>;
export const groupFromSlug = (slug: string | undefined): Group | undefined =>
  (Object.keys(groupSlug) as Group[]).find((group) => groupSlug[group] === slug);

export const themeClass = (theme: Theme) => `t-${theme}`;
