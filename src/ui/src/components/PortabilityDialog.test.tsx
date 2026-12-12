import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PortabilityDialog from './PortabilityDialog';
import { cleanupApiMock, setupApiMock } from '../test/apiMock';
import { MOCK_USER_STATE } from '../test/melodeeFixtures';
import { relayJson, relayNoContent, setupRelayFetchMock } from '../test/relayFetchMock';
import { fireEvent, render, screen, waitFor } from '../test/testUtils';

const importPlan = (overrides: Record<string, unknown> = {}) => ({
  id: 'plan-1',
  targetAccountId: 'account-1',
  createdBy: 'account-1',
  sourceNamespace: 'melodee',
  sourceInstance: 'test',
  schemaVersion: 'melodee-user-state/1',
  contentDigest: 'a'.repeat(64),
  status: 'preview',
  itemCount: 10,
  appliedCount: 0,
  conflictCount: 2,
  unresolvedCount: 1,
  cursorOrdinal: 0,
  planRevision: 1,
  createdAtMillis: 1,
  appliedAtMillis: null,
  ...overrides,
});

const importStats = {
  total: 10,
  added: 4,
  alreadyExisted: 3,
  conflicts: 2,
  pending: 10,
  unresolved: 1,
  missingTracks: 0,
  missingArtists: 0,
  missingReleases: 0,
  foundPercent: 90,
  completedPercent: 0,
};

const previewResponse = (overrides: Record<string, unknown> = {}) => ({
  plan: importPlan(),
  replayed: false,
  stats: importStats,
  conflicts: [
    { ordinal: 1, kind: 'favorite', decision: 'conflict', detail: 'Local is newer', sourceRef: 'legacy-ref-1' },
  ],
  unresolved: [
    { ordinal: 2, kind: 'rating', decision: 'unresolved', detail: 'No match', sourceRef: 'legacy-ref-2' },
  ],
  ...overrides,
});

const stateFile = () => new File(
  [JSON.stringify(MOCK_USER_STATE.document)],
  'state.json',
  { type: 'application/json' },
);

const chooseFile = async () => {
  fireEvent.click(screen.getByRole('tab', { name: 'Import' }));
  const input = (await screen.findByTestId('portability-file')) as HTMLInputElement;
  fireEvent.change(input, { target: { files: [stateFile()] } });
  await screen.findByText('state.json');
};

describe('PortabilityDialog', () => {
  beforeEach(() => {
    setupApiMock();
    Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:state'), configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
  });

  afterEach(() => {
    cleanupApiMock();
    vi.restoreAllMocks();
  });

  const renderDialog = () => render(<PortabilityDialog open onClose={vi.fn()} />);

  it('downloads the portable listener state document', async () => {
    const relay = setupRelayFetchMock({
      'GET /user-state/export': () => relayJson(200, MOCK_USER_STATE),
    });
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Download my listener state' }));

    expect(await screen.findByText('Your listener state was downloaded.')).toBeInTheDocument();
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(relay.requests.some((request) => request.path.endsWith('/user-state/export'))).toBe(true);
  });

  it('previews a file, requires explicit confirmation, then applies it', async () => {
    const relay = setupRelayFetchMock({
      'POST /user-state/import/preview': () => relayJson(201, previewResponse()),
      'POST /user-state/imports/plan-1/apply': () => relayJson(200, {
        status: 'applied',
        appliedNow: 10,
        remaining: 0,
        planRevision: 2,
        appliedTotal: 10,
      }),
    });
    renderDialog();

    await chooseFile();
    fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));

    expect(await screen.findByText('Import preview')).toBeInTheDocument();
    expect(screen.getByText('legacy-ref-1')).toBeInTheDocument();
    expect(screen.getByText('legacy-ref-2')).toBeInTheDocument();

    const previewRequest = relay.requests.find((request) => request.path.endsWith('/user-state/import/preview'));
    expect(previewRequest?.body).toMatchObject({
      document: { schema: 'melodee-user-state/1' },
    });
    expect((previewRequest?.body as { idempotencyKey?: string }).idempotencyKey).toBeTruthy();

    // No write happens until the confirmation dialog is accepted.
    fireEvent.click(screen.getByRole('button', { name: 'Apply import' }));
    expect(await screen.findByText('Apply this import?')).toBeInTheDocument();
    expect(relay.requests.some((request) => request.path.includes('/apply'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect((await screen.findAllByText('Applied 10 items.')).length).toBeGreaterThan(0);
    const applyRequest = relay.requests.find(
      (request) => request.method === 'POST' && request.path.endsWith('/user-state/imports/plan-1/apply'),
    );
    expect(applyRequest?.body).toEqual({ planRevision: 1, limit: 1000 });
  });

  it('queues the durable job for a plan above the batch threshold', async () => {
    const relay = setupRelayFetchMock({
      'POST /user-state/import/preview': () =>
        relayJson(201, previewResponse({ plan: importPlan({ itemCount: 1001 }) })),
      'POST /user-state/imports/plan-1/apply-job': () => relayJson(202, { jobId: 'job-1' }),
    });
    renderDialog();

    await chooseFile();
    fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
    expect(await screen.findByText('Import preview')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply import' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));

    expect((await screen.findAllByText(/Import queued as job job-1/)).length).toBeGreaterThan(0);
    expect(relay.requests.some((request) => request.path.endsWith('/apply-job'))).toBe(true);
    expect(relay.requests.some((request) => request.path.endsWith('/apply'))).toBe(false);
  });

  it('rejects a file that is not a Melodee user-state document', async () => {
    renderDialog();
    fireEvent.click(screen.getByRole('tab', { name: 'Import' }));
    const input = (await screen.findByTestId('portability-file')) as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['{"hello":"world"}'], 'nope.json', { type: 'application/json' })] },
    });

    expect(await screen.findByText(/not a valid Melodee user-state document/)).toBeInTheDocument();
  });

  it('search-matches and resolves an unresolved legacy reference', async () => {
    const relay = setupRelayFetchMock({
      'GET /user-state/unresolved': () =>
        relayJson(200, {
          items: [{
            id: 'unresolved-1',
            legacyRef: 'Legacy Song',
            hints: 'Legacy Song',
            firstSeenMillis: 1_700_000_000_000,
          }],
        }),
      'GET /search': () =>
        relayJson(200, {
          artists: [],
          releases: [],
          nextCursors: {},
          tracks: [{ id: 'track-9', title: 'Found Track', favorite: false }],
        }),
      'POST /user-state/unresolved/unresolved-1/resolve': () => relayNoContent(),
    });
    renderDialog();

    fireEvent.click(screen.getByRole('tab', { name: 'Unresolved' }));
    expect((await screen.findAllByText('Legacy Song')).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Found Track')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use this Track' }));

    const resolve = screen.getByRole('button', { name: 'Resolve' });
    await waitFor(() => expect(resolve).not.toBeDisabled());
    fireEvent.click(resolve);

    expect(await screen.findByText('Reference resolved.')).toBeInTheDocument();
    const resolveRequest = relay.requests.find((request) => request.path.endsWith('/resolve'));
    expect(resolveRequest?.body).toEqual({ trackId: 'track-9' });
    await waitFor(() => expect(screen.queryByText('Legacy Song')).not.toBeInTheDocument());
  });
});
