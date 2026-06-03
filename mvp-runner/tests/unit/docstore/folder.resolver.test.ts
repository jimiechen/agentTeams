import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FolderResolver } from '../../../src/docstore/folder.resolver';

describe('FolderResolver', () => {
  it('阶段四简化实现：直接返回 rootFolderToken', () => {
    const resolver = new FolderResolver('fld_root_token');
    const result = resolver.resolve('task001', 'PMCLI');

    expect(result).toBe('fld_root_token');
  });

  it('不同 taskId 返回相同 root token（阶段四无分层）', () => {
    const resolver = new FolderResolver('fld_root');

    const r1 = resolver.resolve('task-001', 'PMCLI');
    const r2 = resolver.resolve('task-002', 'DEVCLI');
    const r3 = resolver.resolve('task-003', 'QuantBot');

    expect(r1).toBe('fld_root');
    expect(r2).toBe('fld_root');
    expect(r3).toBe('fld_root');
  });

  it('root token 为空时返回空字符串', () => {
    const resolver = new FolderResolver('');
    expect(resolver.resolve('task-x', 'PMCLI')).toBe('');
  });

  it('特殊字符 taskId 不影响返回值', () => {
    const resolver = new FolderResolver('fld_root');
    const specialIds = ['task/with/slashes', 'task-with-dashes', 'task_with_underscores'];

    for (const id of specialIds) {
      expect(resolver.resolve(id, 'PMCLI')).toBe('fld_root');
    }
  });
});
