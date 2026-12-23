import React, { useEffect } from 'react';
import type { SettingsPageId } from '../../../../shared/settingsCentre';
import { usePortal } from '../../../context/PortalContext';

/** An address from before the settings centre (#hr/settings, #recruitment/settings) goes on to the page there. */
export const MovedToSettings: React.FC<{ page: SettingsPageId }> = ({ page }) => {
  const { setActiveTab } = usePortal();
  useEffect(() => setActiveTab('admin', page), [setActiveTab, page]);
  return null;
};
