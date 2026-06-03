export class FolderResolver {
  constructor(private rootFolderToken: string) {}

  resolve(taskId: string, target: string): string {
    // 阶段四简化：直接返回 root folder token
    // 阶段五再做 YYYY-MM/target/taskId 分层
    return this.rootFolderToken;
  }
}
