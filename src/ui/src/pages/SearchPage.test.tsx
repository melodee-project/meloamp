import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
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
  await waitFor(() => expect(screen.getByLabelText('Location').textContent).toBe('/search'));
});

describe('search debounce', () => {
  const empty = { artists: [], releases: [], tracks: [], nextCursors: {} };

  test('sends one request for the settled term, not one per keystroke', async () => {
    const searched: string[] = [];
    setupRelayFetchMock({
      'GET /search': (_init, path) => {
        const params = new URL(path!, 'http://localhost').searchParams;
        if (params.get('type') !== 'tracks') return relayJson(200, empty);
        const term = params.get('q') ?? '';
        searched.push(term);
        return relayJson(200, result(`Result ${term}`));
      },
    });

    render(<SearchPage />, { initialEntries: ['/search'] });
    const input = screen.getByPlaceholderText(/search artists/i);
    for (const value of ['a', 'am', 'amo', 'amon']) {
      fireEvent.change(input, { target: { value } });
    }

    expect(await screen.findByText('Result amon')).toBeInTheDocument();
    expect(searched).toEqual(['amon']);
  });

  test('adopts an external URL change immediately and does not bounce back', async () => {
    function Navigator() {
      const navigate = useNavigate();
      return <button onClick={() => navigate('/search?q=new')}>go-new</button>;
    }
    setupRelayFetchMock({
      'GET /search': (_init, path) => {
        const params = new URL(path!, 'http://localhost').searchParams;
        if (params.get('type') !== 'tracks') return relayJson(200, empty);
        return relayJson(200, result(`Result ${params.get('q')}`));
      },
    });

    render(
      <>
        <SearchPage />
        <LocationProbe />
        <Navigator />
      </>,
      { initialEntries: ['/search?q=old'] },
    );

    expect(await screen.findByText('Result old')).toBeInTheDocument();
    fireEvent.click(screen.getByText('go-new'));

    expect(await screen.findByText('Result new')).toBeInTheDocument();
    expect(screen.getByLabelText('Location')).toHaveTextContent('/search?q=new');
  });

  test('keeps a character typed right after clearing the input', async () => {
    setupRelayFetchMock({
      'GET /search': (_init, path) => {
        const params = new URL(path!, 'http://localhost').searchParams;
        if (params.get('type') !== 'tracks') return relayJson(200, empty);
        return relayJson(200, result(`Result ${params.get('q')}`));
      },
    });

    render(
      <>
        <SearchPage />
        <LocationProbe />
      </>,
      { initialEntries: ['/search?q=old'] },
    );
    expect(await screen.findByText('Result old')).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/search artists/i);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.change(input, { target: { value: 'B' } });

    expect(input).toHaveValue('B');
    expect(await screen.findByText('Result B')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Location')).toHaveTextContent('/search?q=B'));
  });

  test('Enter commits without waiting for the debounce', async () => {
    setupRelayFetchMock({
      'GET /search': (_init, path) => {
        const params = new URL(path!, 'http://localhost').searchParams;
        if (params.get('type') !== 'tracks') return relayJson(200, empty);
        return relayJson(200, result(`Result ${params.get('q')}`));
      },
    });
    render(<SearchPage />, { initialEntries: ['/search'] });

    const input = screen.getByPlaceholderText(/search artists/i);
    fireEvent.change(input, { target: { value: 'instant' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('Result instant')).toBeInTheDocument();
  });
});
