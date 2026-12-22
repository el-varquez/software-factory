import { ROLE_NAMES } from './defaults.js';

const [orchestrator, adviser, reviewer] = ROLE_NAMES;

export function laneNamesOf(config) {
  return [orchestrator, adviser, ...config.workers, reviewer];
}

export function sessionSettingsOf(config, name) {
  const setting = settingOf(config, name);
  if (setting === undefined) {
    throw new Error(`no session named ${name} in config.json`);
  }
  return { model: setting.model, effort: setting.effort };
}

function settingOf(config, name) {
  const { sessions } = config.models;
  if (name === orchestrator) {
    return sessions.orchestrator;
  }
  if (name === adviser) {
    return sessions.adviser;
  }
  if (name === reviewer) {
    return sessions.reviewer;
  }
  return config.workers.includes(name) ? sessions.workers : undefined;
}
