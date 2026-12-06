import React from 'react';
import { Typography, Card, CardContent } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Statistic } from '../apiModels';

interface StatisticCardProps {
  stat: Statistic;
  /** When set, the whole card is an accessible button. */
  onClick?: () => void;
}

export default function StatisticCard({ stat, onClick }: StatisticCardProps) {
  const { t } = useTranslation();
  const interactive = Boolean(onClick);

  return (
    <Card
      onClick={onClick}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      sx={{
        width: 160,
        minWidth: 160,
        display: 'flex',
        alignItems: 'center',
        p: 1,
        m: 1,
        cursor: interactive ? 'pointer' : undefined,
        '&:hover': interactive ? { boxShadow: 4 } : undefined,
      }}
    >
      <CardContent sx={{ flex: 1, p: 1 }}>
        <Typography variant="h6">{t(`statistic.${stat.title}`, stat.title)}</Typography>
        <Typography variant="subtitle2" color="text.secondary">{stat.data}</Typography>
      </CardContent>
    </Card>
  );
}
