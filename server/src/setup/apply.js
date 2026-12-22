import * as nodeFs from 'node:fs/promises';
import path from 'node:path';

export function backupStampOf(date) {
  const day = [date.getFullYear(), twoDigits(date.getMonth() + 1), twoDigits(date.getDate())].join('-');
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(twoDigits).join('');
  return `${day}-${time}`;
}

function twoDigits(value) {
  return String(value).padStart(2, '0');
}

export async function applyPlan({ writes, changes, moves, dirs, projectsFolder, stamp, fs = nodeFs, print }) {
  const oldCopies = changes.filter(hasOldCopy).map((change) => change.path);
  if (oldCopies.length > 0 || moves.length > 0) {
    const backupFolder = await claimBackupFolderOf({ projectsFolder, stamp, fs });
    await keepOldCopiesOf({ oldCopies, backupFolder, projectsFolder, fs, print });
    await keepMovedFilesOf({ moves, backupFolder, projectsFolder, fs, print });
  }
  for (const dir of dirs) {
    await fs.mkdir(dir, { recursive: true });
  }
  await writeFilesOf({ writes, changedPaths: new Set(changes.map((change) => change.path)), fs, print });
}

function hasOldCopy(change) {
  return change.before !== null;
}

async function claimBackupFolderOf({ projectsFolder, stamp, fs }) {
  const backupsFolder = path.join(projectsFolder, '.factory', 'backups');
  await fs.mkdir(backupsFolder, { recursive: true });
  for (let attempt = 1; ; attempt += 1) {
    const folder = path.join(backupsFolder, attempt === 1 ? stamp : `${stamp}-${attempt}`);
    if (await createFolderIfNew(folder, fs)) {
      return folder;
    }
  }
}

async function createFolderIfNew(folder, fs) {
  try {
    await fs.mkdir(folder);
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') {
      return false;
    }
    throw error;
  }
}

async function keepOldCopiesOf({ oldCopies, backupFolder, projectsFolder, fs, print }) {
  for (const filePath of oldCopies) {
    const backupPath = backupPathOf(backupFolder, projectsFolder, filePath);
    await makeParentFolderOf(backupPath, fs);
    await fs.copyFile(filePath, backupPath);
    print(`Kept your old copy as ${backupPath}`);
  }
}

async function keepMovedFilesOf({ moves, backupFolder, projectsFolder, fs, print }) {
  for (const filePath of moves) {
    const backupPath = backupPathOf(backupFolder, projectsFolder, filePath);
    await makeParentFolderOf(backupPath, fs);
    await fs.rename(filePath, backupPath);
    print(`Kept your old copy as ${backupPath}`);
  }
}

async function writeFilesOf({ writes, changedPaths, fs, print }) {
  for (const write of writes) {
    if (changedPaths.has(write.path)) {
      await makeParentFolderOf(write.path, fs);
      await fs.writeFile(write.path, write.after);
      print(`Wrote ${write.path}`);
    } else {
      print(`Unchanged ${write.path}`);
    }
  }
}

function backupPathOf(backupFolder, projectsFolder, filePath) {
  return path.join(backupFolder, path.relative(projectsFolder, filePath));
}

async function makeParentFolderOf(filePath, fs) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}
