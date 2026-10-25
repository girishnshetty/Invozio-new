import dotenv from 'dotenv';
import { productionConfig } from '../api/productionConfig';
dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });
try {
  const config = productionConfig({
    ...process.env,
    ...(process.argv.includes('--production')
      ? { NODE_ENV: 'production' }
      : {}),
  });
  console.log(
    JSON.stringify(
      {
        valid: true,
        mode: config.production ? 'production' : 'local',
        https: config.origin?.startsWith('https://') || false,
        persistentDataConfigured: !!process.env.INVOZIO_DATA_DIR,
        proxyConfigured: !!config.trustProxy,
        publicSignup: config.signupEnabled,
        recoveryIntervalHours: config.recoveryHours,
      },
      null,
      2,
    ),
  );
} catch (error: any) {
  console.error(error.message);
  process.exitCode = 1;
}
