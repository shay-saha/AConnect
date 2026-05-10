type LoadedDb = {
  mod: typeof import('../db');
  rawDb: {
    getAllAsync: jest.Mock;
    getFirstAsync: jest.Mock;
    runAsync: jest.Mock;
    execAsync: jest.Mock;
    withTransactionAsync: jest.Mock;
  };
  fileSystemMock: {
    documentDirectory: string;
    getInfoAsync: jest.Mock;
    deleteAsync: jest.Mock;
  };
  openDatabaseSyncMock: jest.Mock;
};

/** Load the DB module with fresh SQLite and file-system mocks for each test. */
const loadDbModule = (): LoadedDb => {
  jest.resetModules();

  const rawDb = {
    getAllAsync: jest.fn(),
    getFirstAsync: jest.fn(),
    runAsync: jest.fn(),
    execAsync: jest.fn(),
    withTransactionAsync: jest.fn(async (fn: Function) => fn()),
  };

  const openDatabaseSyncMock = jest.fn(() => rawDb);

  const fileSystemMock = {
    documentDirectory: 'file:///mock/document/',
    getInfoAsync: jest.fn(),
    deleteAsync: jest.fn(),
  };

  jest.doMock('expo-sqlite', () => ({
    openDatabaseSync: openDatabaseSyncMock,
  }));

  jest.doMock('expo-file-system/legacy', () => fileSystemMock);

  const mod = require('../db') as typeof import('../db');
  return { mod, rawDb, fileSystemMock, openDatabaseSyncMock };
};

describe('lib/db', () => {
  let consoleLogSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleWarnSpy.mockRestore();
  });

  it('opens the SQLite database with expected filename', () => {
    const { openDatabaseSyncMock } = loadDbModule();
    expect(openDatabaseSyncMock).toHaveBeenCalledWith('chat_vault.db');
  });

  it('serializes queued db.runAsync calls', async () => {
    const { mod, rawDb } = loadDbModule();

    let resolveFirst: (value: any) => void = () => {};
    rawDb.runAsync
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve as (value: any) => void;
          })
      )
      .mockResolvedValueOnce({ changes: 1, lastInsertRowId: 2 });

    const first = mod.db.runAsync('SQL_1');
    const second = mod.db.runAsync('SQL_2');

    await Promise.resolve();

    expect(rawDb.runAsync).toHaveBeenCalledTimes(1);
    expect(rawDb.runAsync).toHaveBeenCalledWith('SQL_1');

    resolveFirst({ changes: 1, lastInsertRowId: 1 });
    await first;
    await second;

    expect(rawDb.runAsync).toHaveBeenCalledTimes(2);
    expect(rawDb.runAsync).toHaveBeenNthCalledWith(2, 'SQL_2');
  });

  it('keeps queue alive after a failed call', async () => {
    const { mod, rawDb } = loadDbModule();

    rawDb.runAsync
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ changes: 1, lastInsertRowId: 1 });

    await expect(mod.db.runAsync('BAD_SQL')).rejects.toThrow('boom');
    await expect(mod.db.runAsync('GOOD_SQL')).resolves.toEqual({
      changes: 1,
      lastInsertRowId: 1,
    });

    expect(rawDb.runAsync).toHaveBeenNthCalledWith(1, 'BAD_SQL');
    expect(rawDb.runAsync).toHaveBeenNthCalledWith(2, 'GOOD_SQL');
  });

  it('withTransactionAsync runs callback with raw tx and returns result', async () => {
    const { mod, rawDb } = loadDbModule();
    rawDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 9 });

    const result = await mod.db.withTransactionAsync(async (tx: any) => {
      expect(tx).toBe(rawDb);
      await tx.runAsync('INSERT INTO table_x VALUES (1);');
      return 42;
    });

    expect(result).toBe(42);
    expect(rawDb.withTransactionAsync).toHaveBeenCalledTimes(1);
    expect(rawDb.runAsync).toHaveBeenCalledWith('INSERT INTO table_x VALUES (1);');
  });

  it('initVault runs pragmas, schema setup, migration, and crash recovery update', async () => {
    const { mod, rawDb } = loadDbModule();
    const setTimeoutSpy = jest
      .spyOn(globalThis, 'setTimeout')
      .mockImplementation((() => 0) as any);

    rawDb.execAsync.mockResolvedValue(undefined);
    rawDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 0 });
    rawDb.getAllAsync.mockResolvedValue([{ name: 'id' }, { name: 'conversationId' }]);

    await mod.initVault();

    expect(rawDb.execAsync.mock.calls.map((c: any[]) => c[0])).toEqual([
      'PRAGMA journal_mode = WAL;',
      'PRAGMA synchronous = NORMAL;',
      'PRAGMA foreign_keys = ON;',
    ]);

    const runSqls = rawDb.runAsync.mock.calls.map((c: any[]) => String(c[0]));
    expect(runSqls.some((sql: string) => sql.includes('CREATE TABLE IF NOT EXISTS messages'))).toBe(true);
    expect(runSqls.some((sql: string) => sql.includes('CREATE TABLE IF NOT EXISTS attachments'))).toBe(true);
    expect(runSqls.some((sql: string) => sql.includes('CREATE TABLE IF NOT EXISTS conversation_sync_state'))).toBe(true);
    expect(runSqls.some((sql: string) => sql.includes('CREATE INDEX IF NOT EXISTS idx_attachments_messageId'))).toBe(true);
    expect(runSqls.some((sql: string) => sql.includes('CREATE INDEX IF NOT EXISTS idx_messages_conversationId'))).toBe(true);
    expect(runSqls.some((sql: string) => sql.includes('CREATE INDEX IF NOT EXISTS idx_messages_createdAtMs'))).toBe(true);
    expect(runSqls.some((sql: string) => sql.includes('CREATE INDEX IF NOT EXISTS idx_messages_conv_createdAtMs'))).toBe(true);
    expect(runSqls.some((sql: string) => sql.includes('ALTER TABLE messages ADD COLUMN type'))).toBe(true);
    expect(runSqls).toContain(
      "UPDATE attachments SET downloadStatus = 'pending' WHERE downloadStatus = 'downloading';"
    );

    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 500);
    setTimeoutSpy.mockRestore();
  });

  it('initVault skips type migration when column already exists', async () => {
    const { mod, rawDb } = loadDbModule();
    const setTimeoutSpy = jest
      .spyOn(globalThis, 'setTimeout')
      .mockImplementation((() => 0) as any);

    rawDb.execAsync.mockResolvedValue(undefined);
    rawDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 0 });
    rawDb.getAllAsync.mockResolvedValue([{ name: 'id' }, { name: 'type' }]);

    await mod.initVault();

    const runSqls = rawDb.runAsync.mock.calls.map((c: any[]) => String(c[0]));
    expect(runSqls.some((sql: string) => sql.includes('ALTER TABLE messages ADD COLUMN type'))).toBe(false);

    setTimeoutSpy.mockRestore();
  });

  it('initVault reconciliation downgrades completed attachment when local file is incomplete', async () => {
    const { mod, rawDb, fileSystemMock } = loadDbModule();
    const setTimeoutSpy = jest.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: any) => {
      fn();
      return 0;
    }) as any);

    rawDb.execAsync.mockResolvedValue(undefined);
    rawDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 0 });
    rawDb.getAllAsync
      .mockResolvedValueOnce([{ name: 'id' }, { name: 'type' }])
      .mockResolvedValueOnce([
        {
          id: 'att_1',
          localPath: 'chat_media/file_1.jpg',
          downloadStatus: 'completed',
          fileSize: 1000,
        },
      ]);

    fileSystemMock.getInfoAsync
      .mockResolvedValueOnce({ exists: true, isDirectory: true })
      .mockResolvedValueOnce({ exists: true, size: 200, isDirectory: false });
    fileSystemMock.deleteAsync.mockResolvedValue(undefined);

    await mod.initVault();
    await new Promise<void>((resolve) => {
      setImmediate(() => resolve());
    });

    expect(fileSystemMock.deleteAsync).toHaveBeenCalledWith(
      'file:///mock/document/chat_media/file_1.jpg',
      { idempotent: true }
    );
    expect(rawDb.runAsync).toHaveBeenCalledWith(
      'UPDATE attachments SET localPath = NULL, downloadStatus = ? WHERE id = ?;',
      ['pending', 'att_1']
    );

    setTimeoutSpy.mockRestore();
  });

  it('clearVault clears DB rows and media directory when it exists', async () => {
    const { mod, rawDb, fileSystemMock } = loadDbModule();

    rawDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 0 });
    fileSystemMock.getInfoAsync.mockResolvedValue({ exists: true, isDirectory: true });
    fileSystemMock.deleteAsync.mockResolvedValue(undefined);

    await mod.clearVault();

    expect(rawDb.withTransactionAsync).toHaveBeenCalledTimes(1);
    expect(rawDb.runAsync).toHaveBeenNthCalledWith(1, 'DELETE FROM attachments;');
    expect(rawDb.runAsync).toHaveBeenNthCalledWith(2, 'DELETE FROM messages;');
    expect(rawDb.runAsync).toHaveBeenNthCalledWith(3, 'DELETE FROM conversation_sync_state;');
    expect(fileSystemMock.getInfoAsync).toHaveBeenCalledWith('file:///mock/document/chat_media/');
    expect(fileSystemMock.deleteAsync).toHaveBeenCalledWith('file:///mock/document/chat_media/', {
      idempotent: true,
    });
  });

  it('clearVault does not throw if DB cleanup fails', async () => {
    const { mod, rawDb, fileSystemMock } = loadDbModule();

    rawDb.runAsync.mockRejectedValue(new Error('delete failed'));
    fileSystemMock.getInfoAsync.mockResolvedValue({ exists: false });

    await expect(mod.clearVault()).resolves.toBeUndefined();
    expect(rawDb.withTransactionAsync).toHaveBeenCalledTimes(1);
  });
});
