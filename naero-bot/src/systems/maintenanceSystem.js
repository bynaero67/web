const { configRepo } = require('../database/repositories');

function getMaintenanceState() {
  const enabled = configRepo.getSetting('maintenance_enabled', 'false') === 'true';
  const reason = configRepo.getSetting(
    'maintenance_reason',
    'Scheduled maintenance is currently in progress. Please check back shortly.'
  );
  return { enabled, reason };
}

function setMaintenanceState(enabled, reason) {
  configRepo.setSetting('maintenance_enabled', enabled ? 'true' : 'false');
  if (reason !== undefined && reason !== null && String(reason).trim()) {
    configRepo.setSetting('maintenance_reason', String(reason).trim());
  }
  return getMaintenanceState();
}

module.exports = {
  getMaintenanceState,
  setMaintenanceState,
};
