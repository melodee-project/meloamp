import React from 'react';
import { fireEvent } from '@testing-library/react';

import ProfilePage from './ProfilePage';
import {
  cleanupApiMock,
  getMockApi,
  setupApiMock,
} from '../test/apiMock';
import * as testUtils from '../test/testUtils';

const PROFILE = {
  publicApiId: '01a1d82d-4c3a-701a-8f2f-b686fdee9cf9',
  username: 'sph',
  email: 'steve@example.test',
  description: 'Listener',
  timeZoneId: 'Europe/London',
  preferredLanguage: 'en-GB',
  preferredTheme: 'dark',
  isAdmin: false,
  isEditor: false,
  updatedAt: '2026-11-14T10:00:00Z',
};

describe('ProfilePage', () => {
  beforeEach(() => {
    setupApiMock();
    getMockApi().onGet('/user/me/profile').reply(200, PROFILE);
    getMockApi().onGet('/user/me').reply(200, {
      ...testUtils.createMockUser(),
      imageUrl: 'http://localhost:4000/images/user_1/1024',
      thumbnailUrl: 'http://localhost:4000/images/user_1/80',
    });
  });

  afterEach(() => {
    cleanupApiMock();
  });

  test('loads the profile and saves the editable fields', async () => {
    getMockApi().onPatch('/user/me/profile').reply(200, {
      ...PROFILE,
      username: 'steve',
      description: 'Curator',
    });

    testUtils.render(<ProfilePage />);

    const username = await testUtils.screen.findByLabelText(/Username/);
    fireEvent.change(username, { target: { value: 'steve' } });
    fireEvent.change(testUtils.screen.getByLabelText(/Description/), {
      target: { value: 'Curator' },
    });
    fireEvent.click(testUtils.screen.getByRole('button', { name: 'Save changes' }));

    await testUtils.waitFor(() => {
      expect(getMockApi().history.patch).toHaveLength(1);
    });
    expect(JSON.parse(String(getMockApi().history.patch?.[0]?.data))).toMatchObject({
      username: 'steve',
      email: 'steve@example.test',
      description: 'Curator',
      timeZoneId: 'Europe/London',
      preferredLanguage: 'en-GB',
      preferredTheme: 'dark',
    });
    expect(await testUtils.screen.findByText('Profile saved.')).toBeInTheDocument();
  });

  test('uploads and removes an avatar through the native self-service routes', async () => {
    getMockApi().onPost('/user/me/avatar').reply(200, {
      message: 'Avatar updated',
      updatedAt: '2026-11-14T10:00:00Z',
    });
    getMockApi().onDelete('/user/me/avatar').reply(200, { message: 'Avatar deleted' });

    testUtils.render(<ProfilePage />);
    const input = await testUtils.screen.findByLabelText('Choose avatar image');
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'avatar.png', {
      type: 'image/png',
    });
    fireEvent.change(input, { target: { files: [file] } });

    await testUtils.waitFor(() => {
      expect(getMockApi().history.post?.some((request) => request.url === '/user/me/avatar')).toBe(
        true,
      );
    });
    expect(await testUtils.screen.findByText('Avatar updated.')).toBeInTheDocument();

    fireEvent.click(testUtils.screen.getByRole('button', { name: 'Remove avatar' }));
    await testUtils.waitFor(() => {
      expect(getMockApi().history.delete?.some((request) => request.url === '/user/me/avatar')).toBe(
        true,
      );
    });
    expect(await testUtils.screen.findByText('Avatar removed.')).toBeInTheDocument();
  });
});
