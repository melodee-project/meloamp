import React from 'react';
import { useLocation } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor } from '../test/testUtils';
import { cleanupApiMock, setupApiMock } from '../test/apiMock';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import { mockTrack } from '../test/melodeeFixtures';
import SearchPage from './SearchPage';

function LocationProbe() {
  const location = useLocation();
  return (
    <output aria-label="Location">
      {location.pathname}
      {location.search}
    </output>
  );
}

beforeEach(() => setupApiMock());
afterEach(() => cleanupApiMock());

const result = (title: string) => ({
  artists: [],
  releases: [],
  tracks: [mockTrack({ title })],
  nextCursors: {},
});

test('an older response cannot replace newer search results or the URL', async () => {
  let finishOld!: (response: Response) => void;
  setupRelayFetchMock({
    'GET /search': (_init, path) => {
      const params = new URL(path!, 'http://localhost').searchParams;
      if (params.get('type') !== 'tracks')
        return relayJson(200, { artists: [], releases: [], tracks: [], nextCursors: {} });
      return params.get('q') === 'old'
        ? new Promise<Response>((resolve) => {
            finishOld = resolve;
          })
        : relayJson(200, result('New result'));
    },
  });
  render(
    <>
      <SearchPage />
      <LocationProbe />
    </>,
    { initialEntries: ['/search?q=old'] },
  );
  await waitFor(() => expect(finishOld).toBeDefined());
  fireEvent.change(screen.getByPlaceholderText(/search artists/i), { target: { value: 'new' } });
  expect(await screen.findByText('New result')).toBeInTheDocument();
  await act(async () => {
    finishOld(relayJson(200, result('Old result')));
  });
  expect(screen.queryByText('Old result')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Location')).toHaveTextContent('/search?q=new');
});

test('clearing the page input cancels the request and removes the URL query', async () => {
  let finish!: (response: Response) => void;
  setupRelayFetchMock({
    'GET /search': (_init, path) => {
      if (!path?.includes('type=tracks'))
        return relayJson(200, { artists: [], releases: [], tracks: [], nextCursors: {} });
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    },
  });
  render(
    <>
      <SearchPage />
      <LocationProbe />
    </>,
    { initialEntries: ['/search?q=old'] },
  );
  await waitFor(() => expect(finish).toBeDefined());
  fireEvent.change(screen.getByPlaceholderText(/search artists/i), { target: { value: '' } });
  await act(async () => {
    finish(relayJson(200, result('Old result')));
  });
  expect(screen.queryByText('Old result')).not.toBeInTheDocument();
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Location')).toHaveTextContent('/search');
  expect(screen.getByLabelText('Location').textContent).not.toContain('?');
});
