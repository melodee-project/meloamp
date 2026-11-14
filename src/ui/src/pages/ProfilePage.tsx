import React, { useRef, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Divider,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';

import {
  apiGet,
  deleteAvatar,
  getApiBaseUrl,
  getProfile,
  updateProfile,
  uploadAvatar,
  unwrapApiResponse,
  type ProfilePatch,
  type UserProfile,
} from '../api';
import type { User } from '../apiModels';
import { useApiEffect } from '../hooks/useApiEffect';
import { readUser, writeUser } from '../storage';
import { getErrorMessage, getErrorStatus } from '../utils/errors';

interface ProfileForm {
  username: string;
  email: string;
  description: string;
  timeZoneId: string;
  preferredLanguage: string;
  preferredTheme: string;
}

function formFromProfile(profile: UserProfile): ProfileForm {
  return {
    username: profile.username,
    email: profile.email,
    description: profile.description ?? '',
    timeZoneId: profile.timeZoneId,
    preferredLanguage: profile.preferredLanguage ?? '',
    preferredTheme: profile.preferredTheme ?? '',
  };
}

function imageWithVersion(url: string | null, version: number): string | null {
  if (!url) return null;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}v=${version}`;
}

function broadcastUser(user: User): void {
  writeUser(user);
  window.dispatchEvent(new CustomEvent('meloamp-user-updated', { detail: user }));
}

/**
 * Listener account self-service (ADR-0178/ADR-0161): the profile fields the
 * native `/user/me/profile` route accepts plus avatar upload/remove through
 * `/user/me/avatar`. Account state, roles, and passwords are deliberately not
 * editable here.
 */
export default function ProfilePage() {
  const { t } = useTranslation();
  const storedUser = readUser() as User | null;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(storedUser?.imageUrl ?? null);
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const avatarInput = useRef<HTMLInputElement>(null);

  useApiEffect(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const [profileResponse, userResponse] = await Promise.all([
        getProfile(signal),
        apiGet<User>('/user/me', { signal }),
      ]);
      if (signal.aborted) return;
      const loaded = unwrapApiResponse<UserProfile>(profileResponse.data);
      const me = unwrapApiResponse<User>(userResponse.data);
      if (!loaded) {
        setError(t('profile.loadError'));
        return;
      }
      setProfile(loaded);
      setForm(formFromProfile(loaded));
      if (me) {
        setAvatarUrl(me.imageUrl);
        broadcastUser(me);
      } else if (!storedUser?.imageUrl) {
        try {
          const origin = new URL(getApiBaseUrl()).origin;
          setAvatarUrl(`${origin}/images/user_${loaded.publicApiId}/512`);
        } catch {
          // Relative deployments keep the initials fallback.
        }
      }
    } catch (cause) {
      if (signal.aborted) return;
      setError(getErrorMessage(cause, t('profile.loadError')));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [t]);

  const refreshUser = async () => {
    const response = await apiGet<User>('/user/me');
    const me = unwrapApiResponse<User>(response.data);
    if (me) {
      setAvatarUrl(me.imageUrl);
      broadcastUser(me);
    }
  };

  const updateField = (field: keyof ProfileForm) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setForm((current) => (current ? { ...current, [field]: value } : current));
  };

  const save = async () => {
    if (!form || !profile) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    const patch: ProfilePatch = {
      username: form.username.trim(),
      email: form.email.trim(),
      description: form.description.trim().length > 0 ? form.description : null,
      timeZoneId: form.timeZoneId.trim() || 'UTC',
      preferredLanguage: form.preferredLanguage.trim() || null,
      preferredTheme: form.preferredTheme.trim() || null,
    };
    try {
      const response = await updateProfile(patch);
      const updated = unwrapApiResponse<UserProfile>(response.data);
      if (updated) {
        setProfile(updated);
        setForm(formFromProfile(updated));
      }
      await refreshUser();
      setNotice(t('profile.saved'));
    } catch (cause) {
      setError(getErrorMessage(cause, t('profile.saveError')));
    } finally {
      setSaving(false);
    }
  };

  const chooseAvatar = async (file: File | null) => {
    if (!file) return;
    setAvatarBusy(true);
    setError(null);
    setNotice(null);
    try {
      await uploadAvatar(file);
      setAvatarVersion((version) => version + 1);
      await refreshUser();
      setNotice(t('profile.avatarUpdated'));
    } catch (cause) {
      setError(getErrorMessage(cause, t('profile.avatarError')));
    } finally {
      setAvatarBusy(false);
      if (avatarInput.current) avatarInput.current.value = '';
    }
  };

  const removeAvatar = async () => {
    setAvatarBusy(true);
    setError(null);
    setNotice(null);
    try {
      await deleteAvatar();
      setAvatarVersion((version) => version + 1);
      await refreshUser();
      setNotice(t('profile.avatarRemoved'));
    } catch (cause) {
      if (getErrorStatus(cause) !== 404) {
        setError(getErrorMessage(cause, t('profile.avatarError')));
      } else {
        setAvatarVersion((version) => version + 1);
        setNotice(t('profile.avatarRemoved'));
      }
    } finally {
      setAvatarBusy(false);
    }
  };

  if (loading && !profile) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 6 }}>
        <CircularProgress aria-label={t('common.loading')} />
      </Box>
    );
  }

  const canSave =
    !!form &&
    !saving &&
    form.username.trim().length >= 3 &&
    form.email.trim().includes('@') &&
    form.timeZoneId.trim().length > 0;

  return (
    <Box sx={{ maxWidth: 760, mx: 'auto', p: { xs: 2, sm: 3 } }}>
      <Typography variant="h4" gutterBottom>
        {t('profile.title')}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        {t('profile.subtitle')}
      </Typography>

      {error ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      ) : null}
      {notice ? (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      ) : null}

      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            {t('profile.avatar')}
          </Typography>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={3}
            sx={{ alignItems: 'flex-start' }}
          >
            <Avatar
              src={imageWithVersion(avatarUrl, avatarVersion) ?? undefined}
              alt={profile?.username ?? ''}
              sx={{ width: 112, height: 112 }}
            >
              {(profile?.username?.[0] ?? '?').toUpperCase()}
            </Avatar>
            <Stack spacing={1.5} sx={{ flex: 1 }}>
              <Typography variant="body2" color="text.secondary">
                {t('profile.avatarHint')}
              </Typography>
              <input
                ref={avatarInput}
                type="file"
                accept="image/jpeg,image/png"
                aria-label={t('profile.chooseAvatar')}
                onChange={(event) => void chooseAvatar(event.target.files?.[0] ?? null)}
                disabled={avatarBusy}
              />
              <Stack direction="row" spacing={1}>
                <Button
                  variant="outlined"
                  color="error"
                  size="small"
                  onClick={() => void removeAvatar()}
                  disabled={avatarBusy}
                >
                  {t('profile.removeAvatar')}
                </Button>
              </Stack>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            {t('profile.account')}
          </Typography>
          <Stack spacing={2.5}>
            <TextField
              label={t('profile.username')}
              value={form?.username ?? ''}
              onChange={updateField('username')}
              fullWidth
              required
              error={!!form && form.username.trim().length < 3}
              helperText={form && form.username.trim().length < 3 ? t('profile.usernameHint') : undefined}
            />
            <TextField
              label={t('profile.email')}
              type="email"
              value={form?.email ?? ''}
              onChange={updateField('email')}
              fullWidth
              required
            />
            <TextField
              label={t('profile.description')}
              value={form?.description ?? ''}
              onChange={updateField('description')}
              fullWidth
              multiline
              minRows={3}
            />
            <Divider />
            <TextField
              label={t('profile.timeZone')}
              value={form?.timeZoneId ?? ''}
              onChange={updateField('timeZoneId')}
              fullWidth
              helperText={t('profile.timeZoneHint')}
            />
            <TextField
              label={t('profile.preferredLanguage')}
              value={form?.preferredLanguage ?? ''}
              onChange={updateField('preferredLanguage')}
              fullWidth
              helperText={t('profile.preferredLanguageHint')}
            />
            <TextField
              label={t('profile.preferredTheme')}
              value={form?.preferredTheme ?? ''}
              onChange={updateField('preferredTheme')}
              fullWidth
              helperText={t('profile.preferredThemeHint')}
            />
            <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button variant="contained" onClick={() => void save()} disabled={!canSave}>
                {saving ? t('common.saving') : t('profile.save')}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
