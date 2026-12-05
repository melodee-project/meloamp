import React from 'react';
import Dashboard from './Dashboard';
import { setupApiMock, cleanupApiMock } from '../test/apiMock';
import { relayJson, setupRelayFetchMock } from '../test/relayFetchMock';
import * as testUtils from '../test/testUtils';

function renderDashboard() {
  // `testUtils.render` already supplies i18n, the MUI theme, and a router.
  return testUtils.render(<Dashboard />);
}

describe('Dashboard', () => {
  beforeEach(() => {
    setupApiMock();
  });

  afterEach(() => {
    cleanupApiMock();
  });

  test('renders the catalog sections from the native API', async () => {
    renderDashboard();

    expect(await testUtils.screen.findByText('Recent Artists')).toBeInTheDocument();
    expect((await testUtils.screen.findAllByText('Artist One')).length).toBeGreaterThan(0);
    expect(testUtils.screen.queryByText('Something went wrong')).toBeNull();
  });

  test('surfaces catalog failures instead of rendering an empty page', async () => {
    setupRelayFetchMock({
      'GET /artists': () => relayJson(500, { error: { code: 'internal', message: 'Server Error' } }),
    });

    renderDashboard();

    expect(await testUtils.screen.findByRole('alert')).toBeInTheDocument();
  });
});
