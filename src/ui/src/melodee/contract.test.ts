/**
 * Contract guard: the client may not invent API surface.
 *
 * `contracts/openapi/v1/openapi.json` is the authoritative Melodee Native API
 * artifact, vendored from the Melodee repository. This test reads it and checks
 * three things that used to be maintained by hand:
 *
 *  1. every `Wire*` type annotated `@schema <Name>` declares exactly the
 *     properties the contract declares — same names, same optionality, nothing
 *     extra and nothing missing;
 *  2. every path `MELODEE_ROUTES` builds exists in the contract, and every
 *     operation the app performs uses a method the contract publishes;
 *  3. no source file reaches for the retired vocabulary (`/rest/…`, `apiKey`,
 *     JWT stream parameters), which no Melodee server answers.
 *
 * If a Melodee release changes the contract, this test fails — which is the
 * point: the failure names the schema, and the types change in the same commit.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MELODEE_ROUTES, TRACK_SORT_DIRECTIONS, TRACK_SORT_FIELDS } from './routes';

const CONTRACT_RELATIVE = 'contracts/openapi/v1/openapi.json';
const PROVENANCE_RELATIVE = 'contracts/openapi/v1/PROVENANCE.json';

/**
 * Walk up from the working directory to the repository root.
 *
 * `import.meta.url` is an http URL under jsdom, so paths are resolved from disk
 * instead: the root is whichever ancestor carries the vendored contract.
 */
function findRepositoryRoot(): string {
  let directory = process.cwd();
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(resolve(directory, CONTRACT_RELATIVE))) return directory;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  throw new Error(`no ${CONTRACT_RELATIVE} found above ${process.cwd()}`);
}

const ROOT = findRepositoryRoot();
/** Where the client source lives, relative to the repository root. */
const HERE = resolve(ROOT, 'src/ui/src/melodee');
const CONTRACT_PATH = resolve(ROOT, CONTRACT_RELATIVE);
const contractBytes = readFileSync(CONTRACT_PATH);
const contract = JSON.parse(contractBytes.toString('utf8')) as Contract;

/**
 * The upstream record that makes a local edit to the vendored artifact fail CI.
 *
 * `PROVENANCE.json` is copied from Melodee alongside the contract. It names the
 * contract version and the digest of the exact bytes Melodee published, so a
 * hand edit that updates `openapi.json` without re-vendoring provenance is
 * detected here instead of silently changing the surface the client is checked
 * against.
 */
interface Provenance {
  contractVersion: string;
  artifactSha256: string;
  sourceRepository: string;
  sourcePath: string;
}
const provenance = JSON.parse(readFileSync(resolve(ROOT, PROVENANCE_RELATIVE), 'utf8')) as Provenance;

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

interface SchemaObject {
  type?: string;
  properties?: Record<string, SchemaObject>;
  required?: string[];
  allOf?: SchemaObject[];
  oneOf?: SchemaObject[];
  $ref?: string;
  items?: SchemaObject;
  enum?: (string | null)[];
}

interface Contract {
  info: { version: string };
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, SchemaObject> };
}

/** Flattened properties of a schema, following `allOf`/`oneOf` compositions. */
function contractProperties(name: string, seen: Set<string> = new Set()): {
  props: Record<string, SchemaObject>;
  required: Set<string>;
} {
  const schema = contract.components.schemas[name];
  if (!schema || seen.has(name)) return { props: {}, required: new Set() };
  seen.add(name);
  const props: Record<string, SchemaObject> = { ...(schema.properties ?? {}) };
  const required = new Set(schema.required ?? []);
  // `allOf` is a true intersection: the subschemas' required members are
  // required here too. `oneOf`/`anyOf` alternatives are not, so their members
  // are only merged into the property set and never into `required`.
  for (const component of schema.allOf ?? []) {
    const ref = component.$ref?.split('/').pop();
    if (ref) {
      const nested = contractProperties(ref, seen);
      Object.assign(props, nested.props);
      for (const name of nested.required) required.add(name);
    }
    Object.assign(props, component.properties ?? {});
    for (const name of component.required ?? []) required.add(name);
  }
  for (const alternative of schema.oneOf ?? []) {
    const ref = alternative.$ref?.split('/').pop();
    if (ref) Object.assign(props, contractProperties(ref, seen).props);
    Object.assign(props, alternative.properties ?? {});
  }
  return { props, required };
}

interface DeclaredInterface {
  name: string;
  schema: string;
  fields: { name: string; optional: boolean; literals: string[] }[];
}

/** Read `@schema`-annotated interfaces straight out of the TypeScript source. */
function declaredInterfaces(file: string): DeclaredInterface[] {
  const source = readFileSync(resolve(HERE, file), 'utf8');
  const found: DeclaredInterface[] = [];
  const pattern = /\/\*\* @schema (\w+) \*\/\s*export interface (\w+)[^{]*\{([\s\S]*?)\n\}/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    const [, schema, name, body] = match;
    const fields = [...body.matchAll(/^\s{2}(?:readonly )?(\w+)(\??):([^;]+);/gm)].map((field) => ({
      name: field[1],
      optional: field[2] === '?',
      literals: [...field[3].matchAll(/'([^']+)'|"([^"]+)"/g)].map((literal) => literal[1] ?? literal[2]),
    }));
    found.push({ name, schema, fields });
  }
  return found;
}

const WIRES = [...declaredInterfaces('wire.ts'), ...declaredInterfaces('capabilities.ts')];

describe('the vendored artifact matches Melodee', () => {
  it('carries the upstream contract version', () => {
    expect(contract.info.version).toBe(provenance.contractVersion);
  });

  it('is byte-for-byte the artifact the provenance digest names', () => {
    expect(sha256(contractBytes)).toBe(provenance.artifactSha256);
  });

  it('records where the artifact came from', () => {
    expect(provenance.sourceRepository).toBeTruthy();
    expect(provenance.sourcePath).toBe('api/openapi/v1/openapi.json');
  });
});

describe('wire types against the Melodee contract', () => {
  it('annotates every wire interface with a contract schema', () => {
    const source = readFileSync(resolve(HERE, 'wire.ts'), 'utf8');
    const interfaces = [...source.matchAll(/^export interface (\w+)/gm)].map((match) => match[1]);
    const annotated = new Set(WIRES.filter((entry) => entry.name.startsWith('Wire')).map((entry) => entry.name));
    expect(interfaces.filter((name) => !annotated.has(name))).toEqual([]);
  });

  it('finds the annotated interfaces', () => {
    expect(WIRES.length).toBeGreaterThan(50);
  });

  for (const entry of WIRES) {
    it(`${entry.name} matches ${entry.schema}`, () => {
      const { props, required } = contractProperties(entry.schema);
      expect(Object.keys(props).length, `${entry.schema} has no properties in the contract`).toBeGreaterThan(0);

      const declared = new Map(entry.fields.map((field) => [field.name, field]));
      const unknown = entry.fields.filter((field) => !(field.name in props)).map((field) => field.name);
      expect(unknown, `${entry.name} declares fields ${entry.schema} does not have`).toEqual([]);

      const missing = Object.keys(props).filter((name) => !declared.has(name));
      expect(missing, `${entry.name} omits contract fields of ${entry.schema}`).toEqual([]);

      const wronglyRequired = Object.keys(props)
        .filter((name) => !required.has(name) && declared.get(name)?.optional === false)
        .map((name) => name);
      expect(wronglyRequired, `${entry.name} marks optional contract fields as required`).toEqual([]);

      const wronglyOptional = [...required].filter((name) => declared.get(name)?.optional === true);
      expect(wronglyOptional, `${entry.name} marks required contract fields as optional`).toEqual([]);

      // Enum members are names too: a union that is missing one (or invented one)
      // is a wire mismatch that property-name checks alone would miss.
      const enums = Object.keys(props)
        .map((name) => ({ name, schema: props[name], declared: declared.get(name) }))
        .filter((field) => Array.isArray(field.schema.enum) && field.declared)
        .map((field) => ({
          name: field.name,
          missing: (field.schema.enum ?? []).filter(
            (value) => value !== null && !field.declared!.literals.includes(value),
          ),
          extra: field.declared!.literals.filter(
            (value) => !(field.schema.enum ?? []).includes(value),
          ),
        }))
        .filter((field) => field.missing.length || field.extra.length);
      expect(enums, `${entry.name} does not match the contract's enum members`).toEqual([]);
    });
  }
});

/** Every route the app builds, with the methods the app performs on it. */
const OPERATIONS: { route: string; path: string; methods: string[] }[] = [
  { route: 'capabilities', path: MELODEE_ROUTES.capabilities(), methods: ['get'] },
  { route: 'deviceCode', path: MELODEE_ROUTES.deviceCode(), methods: ['post'] },
  { route: 'deviceToken', path: MELODEE_ROUTES.deviceToken(), methods: ['post'] },
  { route: 'principal', path: MELODEE_ROUTES.principal(), methods: ['get'] },
  { route: 'automationCredentialSelf', path: MELODEE_ROUTES.automationCredentialSelf(), methods: ['delete'] },
  { route: 'artists', path: MELODEE_ROUTES.artists(), methods: ['get'] },
  { route: 'artist', path: MELODEE_ROUTES.artist('x'), methods: ['get'] },
  { route: 'artistRelationships', path: MELODEE_ROUTES.artistRelationships('x'), methods: ['get'] },
  { route: 'releases', path: MELODEE_ROUTES.releases(), methods: ['get'] },
  { route: 'release', path: MELODEE_ROUTES.release('x'), methods: ['get'] },
  { route: 'tracks', path: MELODEE_ROUTES.tracks(), methods: ['get'] },
  { route: 'randomTracks', path: MELODEE_ROUTES.randomTracks(), methods: ['get'] },
  { route: 'track', path: MELODEE_ROUTES.track('x'), methods: ['get'] },
  { route: 'trackStream', path: MELODEE_ROUTES.trackStream('x'), methods: ['get'] },
  { route: 'genres', path: MELODEE_ROUTES.genres(), methods: ['get'] },
  { route: 'search', path: MELODEE_ROUTES.search(), methods: ['get'] },
  { route: 'autoplay', path: MELODEE_ROUTES.autoplay(), methods: ['get'] },
  { route: 'favorites', path: MELODEE_ROUTES.favorites(), methods: ['get'] },
  { route: 'favoriteArtists', path: MELODEE_ROUTES.favoriteArtists(), methods: ['get'] },
  { route: 'ratedArtists', path: MELODEE_ROUTES.ratedArtists(), methods: ['get'] },
  { route: 'ratedReleases', path: MELODEE_ROUTES.ratedReleases(), methods: ['get'] },
  { route: 'ratedTracks', path: MELODEE_ROUTES.ratedTracks(), methods: ['get'] },
  { route: 'favorite', path: MELODEE_ROUTES.favorite('x'), methods: ['put', 'delete'] },
  { route: 'listenerState', path: MELODEE_ROUTES.listenerState('x'), methods: ['get'] },
  { route: 'rating', path: MELODEE_ROUTES.rating('x'), methods: ['put', 'delete'] },
  { route: 'dislike', path: MELODEE_ROUTES.dislike('x'), methods: ['put', 'delete'] },
  { route: 'trackPin', path: MELODEE_ROUTES.trackPin('x'), methods: ['put', 'delete'] },
  { route: 'artistFavorite', path: MELODEE_ROUTES.artistFavorite('x'), methods: ['put', 'delete'] },
  { route: 'artistRating', path: MELODEE_ROUTES.artistRating('x'), methods: ['put', 'delete'] },
  { route: 'artistDislike', path: MELODEE_ROUTES.artistDislike('x'), methods: ['put', 'delete'] },
  { route: 'artistPin', path: MELODEE_ROUTES.artistPin('x'), methods: ['put', 'delete'] },
  { route: 'releaseFavorite', path: MELODEE_ROUTES.releaseFavorite('x'), methods: ['put', 'delete'] },
  { route: 'releaseRating', path: MELODEE_ROUTES.releaseRating('x'), methods: ['put', 'delete'] },
  { route: 'releaseDislike', path: MELODEE_ROUTES.releaseDislike('x'), methods: ['put', 'delete'] },
  { route: 'releasePin', path: MELODEE_ROUTES.releasePin('x'), methods: ['put', 'delete'] },
  { route: 'plays', path: MELODEE_ROUTES.plays(), methods: ['post'] },
  { route: 'history', path: MELODEE_ROUTES.history(), methods: ['get'] },
  { route: 'recent', path: MELODEE_ROUTES.recent(), methods: ['get'] },
  { route: 'listeningStats', path: MELODEE_ROUTES.listeningStats(), methods: ['get'] },
  { route: 'catalogStats', path: MELODEE_ROUTES.catalogStats(), methods: ['get'] },
  { route: 'userStateExport', path: MELODEE_ROUTES.userStateExport(), methods: ['get'] },
  { route: 'userStateImportPreview', path: MELODEE_ROUTES.userStateImportPreview(), methods: ['post'] },
  { route: 'userStateImports', path: MELODEE_ROUTES.userStateImports(), methods: ['get'] },
  { route: 'userStateImport', path: MELODEE_ROUTES.userStateImport('x'), methods: ['get'] },
  { route: 'userStateImportApply', path: MELODEE_ROUTES.userStateImportApply('x'), methods: ['post'] },
  { route: 'userStateImportApplyJob', path: MELODEE_ROUTES.userStateImportApplyJob('x'), methods: ['post'] },
  { route: 'userStateUnresolved', path: MELODEE_ROUTES.userStateUnresolved(), methods: ['get'] },
  { route: 'userStateResolveUnresolved', path: MELODEE_ROUTES.userStateResolveUnresolved('x'), methods: ['post'] },
  { route: 'playlists', path: MELODEE_ROUTES.playlists(), methods: ['get', 'post'] },
  { route: 'playlist', path: MELODEE_ROUTES.playlist('x'), methods: ['get', 'put', 'delete'] },
  { route: 'playlistEntries', path: MELODEE_ROUTES.playlistEntries('x'), methods: ['post'] },
  { route: 'playlistEntry', path: MELODEE_ROUTES.playlistEntry('x', 'y'), methods: ['put', 'delete'] },
  { route: 'playlistOrder', path: MELODEE_ROUTES.playlistOrder('x'), methods: ['put'] },
  { route: 'playlistExport', path: MELODEE_ROUTES.playlistExport('x'), methods: ['get'] },
  { route: 'playlistImport', path: MELODEE_ROUTES.playlistImport(), methods: ['post'] },
  { route: 'playlistDefinitions', path: MELODEE_ROUTES.playlistDefinitions(), methods: ['get', 'post'] },
  { route: 'playlistDefinition', path: MELODEE_ROUTES.playlistDefinition('x'), methods: ['get'] },
  { route: 'playlistActive', path: MELODEE_ROUTES.playlistActive('x'), methods: ['put'] },
  { route: 'playlistPreview', path: MELODEE_ROUTES.playlistPreview(), methods: ['post'] },
  { route: 'playlistEvaluations', path: MELODEE_ROUTES.playlistEvaluations('x'), methods: ['post'] },
  {
    route: 'playlistEvaluation',
    path: MELODEE_ROUTES.playlistEvaluation('x'),
    methods: ['get', 'delete'],
  },
  {
    route: 'playlistEvaluationSnapshot',
    path: MELODEE_ROUTES.playlistEvaluationSnapshot('x'),
    methods: ['get'],
  },
  { route: 'communitySharing', path: MELODEE_ROUTES.communitySharing(), methods: ['get', 'put'] },
  { route: 'mqlFields', path: MELODEE_ROUTES.mqlFields(), methods: ['get'] },
  { route: 'mqlValidate', path: MELODEE_ROUTES.mqlValidate(), methods: ['post'] },
  { route: 'mqlExecute', path: MELODEE_ROUTES.mqlExecute(), methods: ['post'] },
  { route: 'shares', path: MELODEE_ROUTES.shares(), methods: ['get', 'post'] },
  { route: 'share', path: MELODEE_ROUTES.share('x'), methods: ['delete'] },
  { route: 'publicShare', path: MELODEE_ROUTES.publicShare('x'), methods: ['get'] },
  { route: 'publicShareStream', path: MELODEE_ROUTES.publicShareStream('x', 'y'), methods: ['get'] },
  { route: 'notifications', path: MELODEE_ROUTES.notifications(), methods: ['get'] },
  { route: 'notificationRead', path: MELODEE_ROUTES.notificationRead('x'), methods: ['put'] },
  { route: 'notificationsReadAll', path: MELODEE_ROUTES.notificationsReadAll(), methods: ['put'] },
];

/** Strip the shared `/api/v1` prefix so a route can be compared as built. */
function contractSuffix(template: string): string {
  return template.startsWith('/api/v1') ? template.slice('/api/v1'.length) : template;
}

/** Compile one contract template into a matcher (`{id}` matches one segment). */
function pathPattern(suffix: string): RegExp {
  const pattern = `^${suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{[^}]+\\\}/g, '[^/]+')}$`;
  return new RegExp(pattern);
}

/**
 * Match a built path onto the most specific contract path template.
 *
 * Exact literal templates win outright: `/tracks/random` must resolve to the
 * contract's literal `/tracks/random`, never to the earlier `{track_id}`
 * template that also matches it. Among parameterized templates the one with the
 * fewest placeholders — and then the longest literal text — wins, so a nested
 * path never collapses onto a shallower sibling.
 */
function contractPathFor(path: string): string | undefined {
  const exact = Object.keys(contract.paths).find((template) => contractSuffix(template) === path);
  if (exact) return exact;

  const parameterCount = (value: string) => (value.match(/\{[^}]+\}/g) ?? []).length;
  const candidates = Object.keys(contract.paths)
    .filter((template) => {
      const suffix = contractSuffix(template);
      return suffix.includes('{') && pathPattern(suffix).test(path);
    })
    .sort((left, right) => {
      const leftSuffix = contractSuffix(left);
      const rightSuffix = contractSuffix(right);
      return parameterCount(leftSuffix) - parameterCount(rightSuffix)
        || rightSuffix.length - leftSuffix.length;
    });
  return candidates[0];
}

describe('contract path resolution', () => {
  it('prefers a literal template over a parameterized sibling', () => {
    expect(contractPathFor('/tracks/random')).toBe('/api/v1/tracks/random');
    expect(contractPathFor('/playlists/definitions')).toBe('/api/v1/playlists/definitions');
  });

  it('still resolves genuinely parameterized paths', () => {
    expect(contractPathFor('/tracks/not-a-real-route')).toBe('/api/v1/tracks/{track_id}');
    expect(contractPathFor('/playlist-evaluations/eval-1/snapshot')).toBe(
      '/api/v1/playlist-evaluations/{evaluation_id}/snapshot',
    );
  });
});

interface QueryParameter {
  name: string;
  in: string;
  schema?: { enum?: (string | null)[] };
}

/** One declared query parameter of a contract operation. */
function contractQueryParameter(path: string, method: string, name: string): QueryParameter | undefined {
  const operation = contract.paths[path]?.[method] as { parameters?: QueryParameter[] } | undefined;
  return operation?.parameters?.find((parameter) => parameter.in === 'query' && parameter.name === name);
}

describe('query parameter enums against the Melodee contract', () => {
  it('the Tracks sort fields are exactly the contract enum', () => {
    expect([...TRACK_SORT_FIELDS]).toEqual(
      contractQueryParameter('/api/v1/tracks', 'get', 'sort')?.schema?.enum,
    );
  });

  it('the Tracks direction values are exactly the contract enum', () => {
    expect([...TRACK_SORT_DIRECTIONS]).toEqual(
      contractQueryParameter('/api/v1/tracks', 'get', 'direction')?.schema?.enum,
    );
  });
});

describe('routes against the Melodee contract', () => {
  for (const operation of OPERATIONS) {
    it(`${operation.route} (${operation.methods.join(',')}) exists`, () => {
      const template = contractPathFor(operation.path);
      expect(template, `no contract path matches /api/v1${operation.path}`).toBeDefined();
      const item = contract.paths[template as string];
      for (const method of operation.methods) {
        expect(item, `${template} does not publish ${method.toUpperCase()}`).toHaveProperty(method);
      }
    });
  }
});

describe('the retired vocabulary stays retired', () => {
  it('every application screen uses the native client instead of the retired transport or route table', () => {
    const scan = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = resolve(directory, entry.name);
      return entry.isDirectory() ? scan(path) : /\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
    });
    const violations = ['pages', 'components', 'detailViews'].flatMap((directory) => scan(resolve(ROOT, 'src/ui/src', directory)))
      .filter((path) => /from\s+['"](?:\.\.\/)+api(?:Routes)?['"]|\bfetch\s*\(|from\s+['"]axios['"]/.test(readFileSync(path, 'utf8')));
    expect(violations, 'screens must use melodee/api.ts and contract routes').toEqual([]);
    expect(existsSync(resolve(ROOT, 'src/ui/src/apiRoutes.ts'))).toBe(false);
    expect(existsSync(resolve(ROOT, 'src/ui/src/api.ts'))).toBe(false);
    expect(existsSync(resolve(ROOT, 'src/ui/src/hooks/usePaginatedList.ts'))).toBe(false);
  });
  const FORBIDDEN: { pattern: RegExp; why: string; files: string[] }[] = [
    {
      pattern: /\/rest\/[a-zA-Z]/,
      why: 'the legacy Subsonic-style /rest API has no Melodee equivalent',
      files: [
        'App.tsx',
        'queueStore.ts',
        'playlistImport.ts',
        '../../electron/melodeeRelay.js',
      ],
    },
    {
      pattern: /API_ROUTES/,
      why: 'the legacy route table pointed at endpoints Melodee does not publish',
      files: ['App.tsx', 'queueStore.ts', 'playlistImport.ts'],
    },
    {
      pattern: /apiKey|passwordLogin|\/auth\/authenticate|\/auth\/refresh/,
      why: 'MeloAmp authenticates with the device grant only',
      files: ['queueStore.ts', 'melodee/session.ts', 'melodee/api.ts', 'melodee/http.ts'],
    },
    {
      pattern: /\bjwt\b|withStreamAuth/,
      why: 'a credential must never appear in a stream URL; the relay authenticates media',
      files: ['queueStore.ts', 'pages/Player.tsx', 'melodee/http.ts'],
    },
  ];

  for (const group of FORBIDDEN) {
    for (const file of group.files) {
      it(`${file} contains no ${group.why}`, () => {
        const source = readFileSync(resolve(ROOT, 'src/ui/src', file), 'utf8');
        const hits = source
          .split('\n')
          .map((line, index) => ({ line, number: index + 1 }))
          .filter(({ line }) => group.pattern.test(line) && !line.includes('/* permit '));
        expect(hits, `${group.why} — found at lines ${hits.map((hit) => hit.number).join(', ')}`).toEqual([]);
      });
    }
  }
});
