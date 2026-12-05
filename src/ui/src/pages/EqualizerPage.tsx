import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Slider,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { EQ_BANDS } from '../hooks/useEqualizer';
import { readUserSettings, subscribeToUserSettings, updateUserSettings } from '../settings';
import { getErrorMessage } from '../utils/errors';

const PRESET_KEY = 'meloamp.equalizerPresets';
interface Preset {
  id: string;
  name: string;
  gains: number[];
}
function readPresets(): Preset[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PRESET_KEY) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter(
      (item): item is Preset =>
        item &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        Array.isArray(item.gains) &&
        item.gains.length === EQ_BANDS.length &&
        item.gains.every(
          (gain: unknown) => typeof gain === 'number' && Number.isFinite(gain) && gain >= -12 && gain <= 12,
        ),
    );
  } catch {
    return [];
  }
}
export default function EqualizerPage() {
  const { t } = useTranslation();
  const [gains, setGains] = useState(() => readUserSettings().equalizerGains);
  const [presets, setPresets] = useState(readPresets);
  const [selected, setSelected] = useState(() =>
    readUserSettings().equalizerGains.every((gain) => gain === 0) ? 'flat' : 'custom',
  );
  const [dialog, setDialog] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => subscribeToUserSettings((settings) => setGains(settings.equalizerGains)), []);
  const apply = (next: number[]) => {
    setGains(next);
    updateUserSettings({ equalizerGains: next });
  };
  const save = (next: Preset[]) => {
    localStorage.setItem(PRESET_KEY, JSON.stringify(next));
    setPresets(next);
  };
  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h5" gutterBottom>
        {t('nav.equalizer')}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        {t('native.localEqualizer')}
      </Typography>
      {error && <Alert severity="error">{error}</Alert>}
      <TextField
        select
        label={t('equalizer.presets')}
        value={selected}
        onChange={(event) => {
          setSelected(event.target.value);
          apply(presets.find((preset) => preset.id === event.target.value)?.gains ?? EQ_BANDS.map(() => 0));
        }}
        sx={{ minWidth: 200 }}
      >
        <MenuItem value="custom" disabled>
          {t('native.customPreset')}
        </MenuItem>
        <MenuItem value="flat">{t('native.flatPreset')}</MenuItem>
        {presets.map((preset) => (
          <MenuItem key={preset.id} value={preset.id}>
            {preset.name}
          </MenuItem>
        ))}
      </TextField>
      {EQ_BANDS.map((frequency, index) => (
        <Box key={frequency} sx={{ my: 2, maxWidth: 600 }}>
          <Typography>{t('native.eqBand', { frequency, gain: gains[index] })}</Typography>
          <Slider
            aria-label={t('native.eqFrequency', { frequency })}
            min={-12}
            max={12}
            step={0.5}
            value={gains[index]}
            onChange={(_, value) => {
              setSelected('custom');
              apply(gains.map((gain, position) => (position === index ? Number(value) : gain)));
            }}
          />
        </Box>
      ))}
      <Button
        onClick={() => {
          setSelected('flat');
          apply(EQ_BANDS.map(() => 0));
        }}
      >
        {t('common.reset')}
      </Button>
      <Button
        onClick={() => {
          setName('');
          setDialog(true);
        }}
      >
        {t('equalizer.saveAsPreset')}
      </Button>
      <Button
        disabled={selected === 'flat' || selected === 'custom'}
        onClick={() => {
          try {
            save(presets.filter((preset) => preset.id !== selected));
            setSelected('custom');
          } catch (cause) {
            setError(getErrorMessage(cause, t('common.error')));
          }
        }}
      >
        {t('common.delete')}
      </Button>
      <Dialog open={dialog} onClose={() => setDialog(false)}>
        <DialogTitle>{t('equalizer.saveAsNewPreset')}</DialogTitle>
        <DialogContent>
          <TextField
            label={t('native.presetName')}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(false)}>{t('common.cancel')}</Button>
          <Button
            disabled={!name.trim()}
            onClick={() => {
              try {
                const id = crypto.randomUUID();
                save([...presets, { id, name: name.trim(), gains: [...gains] }]);
                setSelected(id);
                setDialog(false);
              } catch (cause) {
                setError(getErrorMessage(cause, t('common.error')));
              }
            }}
          >
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
