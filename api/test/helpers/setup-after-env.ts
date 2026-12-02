import { closeTestDb } from './db';
import { removeTestStorageDir } from './storage';

afterAll(async () => {
  await closeTestDb();
  removeTestStorageDir();
});
