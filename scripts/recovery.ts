import path from 'node:path';
import { existsSync } from 'node:fs';
import { WorkspaceStorage } from '../api/storage';
import {
  createRecoveryBundle,
  restoreRecoveryBundle,
  verifyRecoveryBundle,
} from '../api/recovery';
const args = process.argv.slice(2),
  command = args[0],
  value = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
const directory = path.resolve(
  value('--data') || process.env.INVOZIO_DATA_DIR || '.data',
);
try {
  if (command === 'backup') {
    if (!existsSync(path.join(directory, 'workspace.sqlite')))
      throw new Error(
        'No existing SQLite workspace found in the selected data directory.',
      );
    const storage = new WorkspaceStorage(directory);
    try {
      console.log(JSON.stringify(await createRecoveryBundle(storage), null, 2));
    } finally {
      storage.close();
    }
  } else if (command === 'verify') {
    if (!value('--backup'))
      throw new Error('Supply --backup with the complete recovery folder.');
    const { manifest, ...result } = await verifyRecoveryBundle(
      value('--backup')!,
    );
    console.log(JSON.stringify(result, null, 2));
  } else if (command === 'restore') {
    if (!value('--backup'))
      throw new Error('Supply --backup with the recovery folder.');
    const apply = args.includes('--apply');
    const confirmation = value('--confirm-target');
    if (
      apply &&
      (!confirmation ||
        !path.isAbsolute(confirmation) ||
        path.resolve(confirmation) !== directory)
    )
      throw new Error(
        `To apply an offline restore, pass --confirm-target with the exact absolute data directory. A dry run is the default.`,
      );
    console.log(
      JSON.stringify(
        await restoreRecoveryBundle(value('--backup')!, directory, apply),
        null,
        2,
      ),
    );
  } else
    throw new Error(
      'Commands: backup --data <folder> | verify --backup <recovery-folder> | restore --backup <folder> --data <target> [--apply --confirm-target <absolute-target>]. Restore defaults to verification only.',
    );
} catch (e: any) {
  console.error(e.message);
  process.exitCode = 1;
}
