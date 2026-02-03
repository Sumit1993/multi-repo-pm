import * as vscode from 'vscode';
import * as cp from 'child_process';
import * as path from 'path';
import * as fs from 'fs';

// Package manager types
type PackageManager = 'npm' | 'yarn' | 'pnpm' | 'bun';

interface PackageInfo {
    name: string;
    version: string;
    path: string;
    relativePath: string;
    children: PackageInfo[];
    parent?: PackageInfo;
    packageManager: PackageManager;
    scripts: string[];
}

interface EnvironmentInfo {
    node: string | null;
    npm: string | null;
    yarn: string | null;
    pnpm: string | null;
    bun: string | null;
    ncu: string | null;
}

// Cache for environment info
let environmentInfo: EnvironmentInfo | null = null;

class PackageTreeItem extends vscode.TreeItem {
    constructor(
        public readonly packageInfo: PackageInfo,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState
    ) {
        super(packageInfo.name, collapsibleState);
        
        const config = vscode.workspace.getConfiguration('multiRepoPM');
        const showVersion = config.get<boolean>('showVersionInfo', true);
        
        // Show version and package manager in description
        const pmIcon = getPackageManagerIcon(packageInfo.packageManager);
        this.description = showVersion && packageInfo.version 
            ? `${pmIcon} v${packageInfo.version} • ${packageInfo.relativePath || '.'}`
            : `${pmIcon} ${packageInfo.relativePath || '.'}`;
        
        this.tooltip = new vscode.MarkdownString();
        this.tooltip.appendMarkdown(`**${packageInfo.name}**\n\n`);
        this.tooltip.appendMarkdown(`- **Version:** ${packageInfo.version || 'unknown'}\n`);
        this.tooltip.appendMarkdown(`- **Package Manager:** ${packageInfo.packageManager}\n`);
        this.tooltip.appendMarkdown(`- **Path:** ${packageInfo.path}\n`);
        if (packageInfo.scripts.length > 0) {
            this.tooltip.appendMarkdown(`- **Scripts:** ${packageInfo.scripts.join(', ')}\n`);
        }
        
        this.contextValue = 'package';
        this.checkboxState = vscode.TreeItemCheckboxState.Checked;
        
        // Set resource URI for the folder
        this.resourceUri = vscode.Uri.file(packageInfo.path);
    }
}

function getPackageManagerIcon(pm: PackageManager): string {
    switch (pm) {
        case 'yarn': return '🧶';
        case 'pnpm': return '📦';
        case 'bun': return '🥟';
        default: return '📦';
    }
}

/**
 * Check if a package.json is a valid npm package (not just a React Native/Expo app.json style)
 * Valid packages should have at least one of: valid version, dependencies, devDependencies, scripts
 */
function isValidPackageJson(pkgPath: string): boolean {
    try {
        const packageJson = JSON.parse(fs.readFileSync(path.join(pkgPath, 'package.json'), 'utf8'));
        
        // Check if version is a valid semver-like string (must start with a digit or v)
        const hasValidVersion = packageJson.version && 
            typeof packageJson.version === 'string' && 
            /^v?\d+(\.\d+)?(\.\d+)?/.test(packageJson.version.trim());
        
        const hasDependencies = packageJson.dependencies && Object.keys(packageJson.dependencies).length > 0;
        const hasDevDependencies = packageJson.devDependencies && Object.keys(packageJson.devDependencies).length > 0;
        const hasScripts = packageJson.scripts && Object.keys(packageJson.scripts).length > 0;
        const hasPeerDependencies = packageJson.peerDependencies && Object.keys(packageJson.peerDependencies).length > 0;
        
        return hasValidVersion || hasDependencies || hasDevDependencies || hasScripts || hasPeerDependencies;
    } catch {
        return false;
    }
}

function detectPackageManager(pkgPath: string): PackageManager {
    const config = vscode.workspace.getConfiguration('multiRepoPM');
    const preferred = config.get<string>('preferredPackageManager', 'auto');
    
    if (preferred !== 'auto') {
        return preferred as PackageManager;
    }
    
    // Check lock files to detect package manager
    if (fs.existsSync(path.join(pkgPath, 'bun.lockb'))) {
        return 'bun';
    }
    if (fs.existsSync(path.join(pkgPath, 'pnpm-lock.yaml'))) {
        return 'pnpm';
    }
    if (fs.existsSync(path.join(pkgPath, 'yarn.lock'))) {
        return 'yarn';
    }
    if (fs.existsSync(path.join(pkgPath, 'package-lock.json'))) {
        return 'npm';
    }
    
    // Check parent directories for lock files (monorepo case)
    let currentDir = path.dirname(pkgPath);
    const root = path.parse(currentDir).root;
    
    while (currentDir !== root) {
        if (fs.existsSync(path.join(currentDir, 'bun.lockb'))) {
            return 'bun';
        }
        if (fs.existsSync(path.join(currentDir, 'pnpm-lock.yaml'))) {
            return 'pnpm';
        }
        if (fs.existsSync(path.join(currentDir, 'yarn.lock'))) {
            return 'yarn';
        }
        if (fs.existsSync(path.join(currentDir, 'package-lock.json'))) {
            return 'npm';
        }
        currentDir = path.dirname(currentDir);
    }
    
    return 'npm'; // Default
}

async function getCommandVersion(command: string): Promise<string | null> {
    return new Promise((resolve) => {
        cp.exec(`${command} --version`, { timeout: 5000 }, (error, stdout) => {
            if (error) {
                resolve(null);
            } else {
                resolve(stdout.trim().replace(/^v/, ''));
            }
        });
    });
}

async function getEnvironmentInfo(): Promise<EnvironmentInfo> {
    if (environmentInfo) {
        return environmentInfo;
    }
    
    const [node, npm, yarn, pnpm, bun, ncu] = await Promise.all([
        getCommandVersion('node'),
        getCommandVersion('npm'),
        getCommandVersion('yarn'),
        getCommandVersion('pnpm'),
        getCommandVersion('bun'),
        getCommandVersion('ncu')
    ]);
    
    environmentInfo = { node, npm, yarn, pnpm, bun, ncu };
    return environmentInfo;
}

// Map commands to package manager equivalents
function getCommand(pm: PackageManager, action: string, args: string[] = []): { cmd: string; args: string[] } {
    const commandMap: Record<string, Record<PackageManager, { cmd: string; args: string[] }>> = {
        'install': {
            npm: { cmd: 'npm', args: ['install', ...args] },
            yarn: { cmd: 'yarn', args: ['install', ...args] },
            pnpm: { cmd: 'pnpm', args: ['install', ...args] },
            bun: { cmd: 'bun', args: ['install', ...args] }
        },
        'ci': {
            npm: { cmd: 'npm', args: ['ci', ...args] },
            yarn: { cmd: 'yarn', args: ['install', '--frozen-lockfile', ...args] },
            pnpm: { cmd: 'pnpm', args: ['install', '--frozen-lockfile', ...args] },
            bun: { cmd: 'bun', args: ['install', '--frozen-lockfile', ...args] }
        },
        'ls': {
            npm: { cmd: 'npm', args: ['ls', ...args] },
            yarn: { cmd: 'yarn', args: ['list', '--pattern', ...args] },
            pnpm: { cmd: 'pnpm', args: ['ls', ...args] },
            bun: { cmd: 'bun', args: ['pm', 'ls', ...args] }
        },
        'outdated': {
            npm: { cmd: 'npm', args: ['outdated', ...args] },
            yarn: { cmd: 'yarn', args: ['outdated', ...args] },
            pnpm: { cmd: 'pnpm', args: ['outdated', ...args] },
            bun: { cmd: 'bun', args: ['outdated', ...args] }
        },
        'update': {
            npm: { cmd: 'npm', args: ['update', ...args] },
            yarn: { cmd: 'yarn', args: ['upgrade', ...args] },
            pnpm: { cmd: 'pnpm', args: ['update', ...args] },
            bun: { cmd: 'bun', args: ['update', ...args] }
        },
        'audit': {
            npm: { cmd: 'npm', args: ['audit', ...args] },
            yarn: { cmd: 'yarn', args: ['audit', ...args] },
            pnpm: { cmd: 'pnpm', args: ['audit', ...args] },
            bun: { cmd: 'bun', args: ['pm', 'audit', ...args] } // bun doesn't have audit yet
        },
        'run': {
            npm: { cmd: 'npm', args: ['run', ...args] },
            yarn: { cmd: 'yarn', args: ['run', ...args] },
            pnpm: { cmd: 'pnpm', args: ['run', ...args] },
            bun: { cmd: 'bun', args: ['run', ...args] }
        }
    };
    
    return commandMap[action]?.[pm] || { cmd: pm, args: [action, ...args] };
}

class PackageTreeDataProvider implements vscode.TreeDataProvider<PackageInfo> {
    private _onDidChangeTreeData = new vscode.EventEmitter<PackageInfo | undefined | null | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    private packages: PackageInfo[] = [];
    private checkedPackages = new Set<string>();

    constructor() {
        this.refresh();
    }

    refresh(): void {
        this.packages = this.discoverPackages();
        // Initially check all packages
        this.checkedPackages.clear();
        this.getAllPackages().forEach(pkg => this.checkedPackages.add(pkg.path));
        this._onDidChangeTreeData.fire();
    }

    private discoverPackages(): PackageInfo[] {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (!workspaceFolders) {
            return [];
        }

        console.log(`[DEBUG] Starting package discovery...`);
        
        // Find all git repositories first
        const allGitRepos: string[] = [];
        for (const folder of workspaceFolders) {
            const repos = this.findAllGitRepos(folder.uri.fsPath);
            console.log(`[DEBUG] Found ${repos.length} git repositories in ${folder.name}`);
            allGitRepos.push(...repos);
        }
        
        // Find all package.json files in all workspace folders
        const allPackagePaths: string[] = [];
        for (const folder of workspaceFolders) {
            const packages = this.findAllPackageJsons(folder.uri.fsPath);
            console.log(`[DEBUG] Found ${packages.length} package.json files in ${folder.name}`);
            allPackagePaths.push(...packages);
        }

        console.log(`[DEBUG] Total git repos: ${allGitRepos.length}`);
        console.log(`[DEBUG] Total package.json files found: ${allPackagePaths.length}`);

        // Build tree from git repos and package paths
        return this.buildTreeFromReposAndPackages(allGitRepos, allPackagePaths, workspaceFolders);
    }

    private findAllGitRepos(rootPath: string, maxDepth: number = 10): string[] {
        const repos: string[] = [];
        const visited = new Set<string>();

        const scan = (dirPath: string, depth: number) => {
            if (depth > maxDepth || visited.has(dirPath)) {
                return;
            }
            visited.add(dirPath);

            try {
                const gitPath = path.join(dirPath, '.git');
                if (fs.existsSync(gitPath)) {
                    repos.push(dirPath);
                    // Don't scan inside this repo's subdirectories for more repos (no nested repos)
                    return;
                }

                // Continue scanning subdirectories
                const entries = fs.readdirSync(dirPath, { withFileTypes: true });
                for (const entry of entries) {
                    if (entry.isDirectory() && 
                        !entry.name.startsWith('.') && 
                        entry.name !== 'node_modules') {
                        scan(path.join(dirPath, entry.name), depth + 1);
                    }
                }
            } catch (err) {
                // Skip directories we can't read
            }
        };

        scan(rootPath, 0);
        return repos;
    }

    private findAllPackageJsons(rootPath: string, maxDepth: number = 10): string[] {
        const packages: string[] = [];
        const visited = new Set<string>();

        const scan = (dirPath: string, depth: number) => {
            if (depth > maxDepth || visited.has(dirPath)) {
                return;
            }
            visited.add(dirPath);

            try {
                const packageJsonPath = path.join(dirPath, 'package.json');
                if (fs.existsSync(packageJsonPath) && isValidPackageJson(dirPath)) {
                    packages.push(dirPath);
                }

                // Continue scanning subdirectories
                const entries = fs.readdirSync(dirPath, { withFileTypes: true });
                for (const entry of entries) {
                    if (entry.isDirectory() && 
                        !entry.name.startsWith('.') && 
                        entry.name !== 'node_modules') {
                        scan(path.join(dirPath, entry.name), depth + 1);
                    }
                }
            } catch (err) {
                // Skip directories we can't read
            }
        };

        scan(rootPath, 0);
        return packages;
    }

    private buildTreeFromReposAndPackages(
        gitRepos: string[], 
        packagePaths: string[], 
        workspaceFolders: readonly vscode.WorkspaceFolder[]
    ): PackageInfo[] {
        const pathToPackage = new Map<string, PackageInfo>();
        const rootPackages: PackageInfo[] = [];

        // Sort git repos by depth (shallowest first)
        const sortedRepos = gitRepos.sort((a, b) => a.split(path.sep).length - b.split(path.sep).length);
        
        // Sort package paths by depth (shallowest first)
        const sortedPaths = packagePaths.sort((a, b) => a.split(path.sep).length - b.split(path.sep).length);

        // Separate packages into those in git repos and those not
        const packagesInRepos = new Set<string>();
        const packagesNotInRepos: string[] = [];

        for (const pkgPath of sortedPaths) {
            const owningRepo = sortedRepos.find(repo => pkgPath.startsWith(repo));
            if (owningRepo) {
                packagesInRepos.add(pkgPath);
            } else {
                packagesNotInRepos.push(pkgPath);
            }
        }

        console.log(`[DEBUG] Packages in git repos: ${packagesInRepos.size}, outside repos: ${packagesNotInRepos.length}`);

        // Create PackageInfo for each git repo
        for (const repoPath of sortedRepos) {
            const folder = workspaceFolders.find(f => repoPath.startsWith(f.uri.fsPath));
            if (!folder) {continue;}

            const relativePath = path.relative(folder.uri.fsPath, repoPath);
            const name = path.basename(repoPath);
            
            const repoPackageJsonPath = path.join(repoPath, 'package.json');
            let repoInfo: PackageInfo;
            
            if (fs.existsSync(repoPackageJsonPath) && isValidPackageJson(repoPath)) {
                repoInfo = this.createPackageInfo(repoPath, name, relativePath);
                console.log(`[DEBUG] Created repo package: ${repoInfo.name} at ${relativePath}`);
            } else {
                repoInfo = {
                    name,
                    version: '',
                    path: repoPath,
                    relativePath,
                    children: [],
                    packageManager: detectPackageManager(repoPath),
                    scripts: []
                };
                console.log(`[DEBUG] Created repo node (no package.json): ${name} at ${relativePath}`);
            }
            
            pathToPackage.set(repoPath, repoInfo);
            rootPackages.push(repoInfo);
        }

        // Create PackageInfo for packages inside git repos
        for (const pkgPath of sortedPaths) {
            if (!packagesInRepos.has(pkgPath) || pathToPackage.has(pkgPath)) {
                continue;
            }

            const owningRepo = sortedRepos.find(repo => pkgPath.startsWith(repo + path.sep))!;
            const relativePath = path.relative(owningRepo, pkgPath);
            const name = path.basename(pkgPath);
            const pkg = this.createPackageInfo(pkgPath, name, relativePath);
            pathToPackage.set(pkgPath, pkg);
            console.log(`[DEBUG] Created package: ${pkg.name} in repo ${path.basename(owningRepo)}`);
        }

        // Build parent-child relationships within git repos
        this.buildTreeWithinRepos(sortedRepos, packagesInRepos, pathToPackage);

        // Handle packages not in git repos - use filesystem structure
        this.buildTreeFromFilesystem(packagesNotInRepos, workspaceFolders, pathToPackage, rootPackages);

        console.log(`[DEBUG] Built tree with ${rootPackages.length} root packages/repos`);
        return rootPackages;
    }

    private buildTreeWithinRepos(
        repos: string[],
        packagesInRepos: Set<string>,
        pathToPackage: Map<string, PackageInfo>
    ): void {
        const sortedPackages = Array.from(packagesInRepos).sort((a, b) => a.split(path.sep).length - b.split(path.sep).length);

        for (const pkgPath of sortedPackages) {
            if (!pathToPackage.has(pkgPath)) {continue;}
            
            const pkg = pathToPackage.get(pkgPath)!;
            if (pkg.parent) {continue;}
            
            const owningRepo = repos.find(repo => pkgPath.startsWith(repo));
            if (!owningRepo || pkgPath === owningRepo) {continue;}

            let parentPath = path.dirname(pkgPath);
            let foundParent = false;

            while (parentPath.length >= owningRepo.length && parentPath !== owningRepo) {
                if (pathToPackage.has(parentPath)) {
                    const parent = pathToPackage.get(parentPath)!;
                    pkg.parent = parent;
                    parent.children.push(pkg);
                    console.log(`[DEBUG] Added ${pkg.name} as child of ${parent.name}`);
                    foundParent = true;
                    break;
                }
                parentPath = path.dirname(parentPath);
            }

            if (!foundParent) {
                const immediateParent = path.dirname(pkgPath);
                if (immediateParent !== owningRepo && this.shouldCreateIntermediateNode(immediateParent, owningRepo, sortedPackages)) {
                    if (!pathToPackage.has(immediateParent)) {
                        const intermediatePkg = this.createIntermediateNode(immediateParent, owningRepo);
                        pathToPackage.set(immediateParent, intermediatePkg);
                        
                        const repoInfo = pathToPackage.get(owningRepo)!;
                        intermediatePkg.parent = repoInfo;
                        repoInfo.children.push(intermediatePkg);
                    }
                    
                    const intermediateNode = pathToPackage.get(immediateParent)!;
                    pkg.parent = intermediateNode;
                    intermediateNode.children.push(pkg);
                    console.log(`[DEBUG] Added ${pkg.name} as child of intermediate ${intermediateNode.name}`);
                } else {
                    const repoInfo = pathToPackage.get(owningRepo)!;
                    pkg.parent = repoInfo;
                    repoInfo.children.push(pkg);
                    console.log(`[DEBUG] Added ${pkg.name} as child of repo ${repoInfo.name}`);
                }
            }
        }
    }

    private buildTreeFromFilesystem(
        packagePaths: string[],
        workspaceFolders: readonly vscode.WorkspaceFolder[],
        pathToPackage: Map<string, PackageInfo>,
        rootPackages: PackageInfo[]
    ): void {
        if (packagePaths.length === 0) {return;}

        console.log(`[DEBUG] Building filesystem-based tree for ${packagePaths.length} packages`);

        // Create PackageInfo for each package
        for (const pkgPath of packagePaths) {
            if (pathToPackage.has(pkgPath)) {continue;}

            const folder = workspaceFolders.find(f => pkgPath.startsWith(f.uri.fsPath));
            if (!folder) {continue;}

            const relativePath = path.relative(folder.uri.fsPath, pkgPath);
            const name = path.basename(pkgPath);
            const pkg = this.createPackageInfo(pkgPath, name, relativePath);
            pathToPackage.set(pkgPath, pkg);
            console.log(`[DEBUG] Created package (no git): ${pkg.name} at ${relativePath}`);
        }

        // Group packages by their parent directories and create structure
        const dirToPackages = new Map<string, string[]>();
        
        for (const pkgPath of packagePaths) {
            const parentDir = path.dirname(pkgPath);
            if (!dirToPackages.has(parentDir)) {
                dirToPackages.set(parentDir, []);
            }
            dirToPackages.get(parentDir)!.push(pkgPath);
        }

        // Create intermediate nodes for directories with multiple packages
        const processedDirs = new Set<string>();
        
        for (const [dirPath, packages] of dirToPackages.entries()) {
            if (packages.length > 1 && !pathToPackage.has(dirPath)) {
                const folder = workspaceFolders.find(f => dirPath.startsWith(f.uri.fsPath));
                if (!folder) {continue;}

                const name = path.basename(dirPath);
                const relativePath = path.relative(folder.uri.fsPath, dirPath);
                const intermediateNode: PackageInfo = {
                    name,
                    version: '',
                    path: dirPath,
                    relativePath,
                    children: [],
                    packageManager: detectPackageManager(dirPath),
                    scripts: []
                };
                pathToPackage.set(dirPath, intermediateNode);
                processedDirs.add(dirPath);
                console.log(`[DEBUG] Created filesystem group: ${name} at ${relativePath}`);
            }
        }

        // Build parent-child relationships
        const sortedPackages = packagePaths.sort((a, b) => a.split(path.sep).length - b.split(path.sep).length);
        
        for (const pkgPath of sortedPackages) {
            const pkg = pathToPackage.get(pkgPath);
            if (!pkg || pkg.parent) {continue;}

            const folder = workspaceFolders.find(f => pkgPath.startsWith(f.uri.fsPath));
            if (!folder) {continue;}

            let parentPath = path.dirname(pkgPath);
            let foundParent = false;

            while (parentPath.length >= folder.uri.fsPath.length && parentPath !== folder.uri.fsPath) {
                if (pathToPackage.has(parentPath)) {
                    const parent = pathToPackage.get(parentPath)!;
                    pkg.parent = parent;
                    parent.children.push(pkg);
                    console.log(`[DEBUG] Added ${pkg.name} as child of ${parent.name} (filesystem)`);
                    foundParent = true;
                    break;
                }
                parentPath = path.dirname(parentPath);
            }

            if (!foundParent) {
                rootPackages.push(pkg);
                console.log(`[DEBUG] Added ${pkg.name} as root package (filesystem)`);
            }
        }

        // Add intermediate nodes that are root-level
        for (const dirPath of processedDirs) {
            const node = pathToPackage.get(dirPath);
            if (node && !node.parent) {
                rootPackages.push(node);
                console.log(`[DEBUG] Added ${node.name} as root group (filesystem)`);
            }
        }
    }

    private shouldCreateIntermediateNode(dirPath: string, workspaceRoot: string, allPaths: string[]): boolean {
        // Create intermediate node if this directory contains multiple packages at the same level
        const childrenAtThisLevel = allPaths.filter(p => path.dirname(p) === dirPath);
        return childrenAtThisLevel.length > 1;
    }

    private createIntermediateNode(dirPath: string, workspaceRoot: string): PackageInfo {
        const name = path.basename(dirPath);
        const relativePath = path.relative(workspaceRoot, dirPath);
        console.log(`[DEBUG] Created intermediate node: ${name} at ${relativePath}`);
        return {
            name,
            version: '',
            path: dirPath,
            relativePath,
            children: [],
            packageManager: detectPackageManager(dirPath),
            scripts: []
        };
    }

    private createPackageInfo(pkgPath: string, name: string, relativePath: string): PackageInfo {
        let version = '';
        let scripts: string[] = [];
        
        try {
            const packageJson = JSON.parse(fs.readFileSync(path.join(pkgPath, 'package.json'), 'utf8'));
            name = packageJson.name || name;
            version = packageJson.version || '';
            scripts = Object.keys(packageJson.scripts || {});
        } catch {
            // Use folder name if package.json can't be read
        }
        
        const packageManager = detectPackageManager(pkgPath);
        
        return {
            name,
            version,
            path: pkgPath,
            relativePath,
            children: [],
            packageManager,
            scripts
        };
    }

    private getSubdirectories(dirPath: string): string[] {
        try {
            return fs.readdirSync(dirPath, { withFileTypes: true })
                .filter(dirent => dirent.isDirectory() && !dirent.name.startsWith('.') && dirent.name !== 'node_modules')
                .map(dirent => path.join(dirPath, dirent.name));
        } catch {
            return [];
        }
    }

    getTreeItem(element: PackageInfo): vscode.TreeItem {
        const hasChildren = element.children.length > 0;
        const item = new PackageTreeItem(
            element,
            hasChildren ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None
        );
        item.checkboxState = this.checkedPackages.has(element.path) 
            ? vscode.TreeItemCheckboxState.Checked 
            : vscode.TreeItemCheckboxState.Unchecked;
        return item;
    }

    getChildren(element?: PackageInfo): PackageInfo[] {
        if (!element) {
            return this.packages;
        }
        return element.children;
    }

    getParent(element: PackageInfo): PackageInfo | undefined {
        return element.parent;
    }

    getAllPackages(): PackageInfo[] {
        const all: PackageInfo[] = [];
        const collect = (packages: PackageInfo[]) => {
            for (const pkg of packages) {
                all.push(pkg);
                collect(pkg.children);
            }
        };
        collect(this.packages);
        return all;
    }

    getCheckedPackages(): PackageInfo[] {
        return this.getAllPackages().filter(pkg => this.checkedPackages.has(pkg.path));
    }

    setChecked(pkg: PackageInfo, checked: boolean): void {
        if (checked) {
            this.checkedPackages.add(pkg.path);
        } else {
            this.checkedPackages.delete(pkg.path);
        }
    }

    selectAll(): void {
        this.getAllPackages().forEach(pkg => this.checkedPackages.add(pkg.path));
        this._onDidChangeTreeData.fire();
    }

    deselectAll(): void {
        this.checkedPackages.clear();
        this._onDidChangeTreeData.fire();
    }

    fireCheckboxChange(): void {
        this._onDidChangeTreeData.fire();
    }
    
    getAllScripts(): string[] {
        const scripts = new Set<string>();
        this.getCheckedPackages().forEach(pkg => {
            pkg.scripts.forEach(s => scripts.add(s));
        });
        return Array.from(scripts).sort();
    }
}

let outputChannel: vscode.OutputChannel;
let treeDataProvider: PackageTreeDataProvider;

/**
 * Prompt for optional additional arguments. Returns undefined if cancelled.
 */
async function promptForOptionalArgs(commandName: string): Promise<string[] | undefined> {
    const config = vscode.workspace.getConfiguration('multiRepoPM');
    const shouldPrompt = config.get<boolean>('promptForArgs', true);
    
    if (!shouldPrompt) {
        return [];
    }
    
    const input = await vscode.window.showInputBox({
        prompt: `Additional arguments for ${commandName} (optional - press Enter to skip)`,
        placeHolder: 'e.g., --force, --legacy-peer-deps'
    });
    
    // undefined means cancelled, empty string means skipped (proceed with no extra args)
    if (input === undefined) {
        return undefined;
    }
    
    return input.trim() ? input.trim().split(/\s+/) : [];
}

export function activate(context: vscode.ExtensionContext) {
    outputChannel = vscode.window.createOutputChannel('Multi-Repo PM');
    treeDataProvider = new PackageTreeDataProvider();

    const treeView = vscode.window.createTreeView('multiRepoPackages', {
        treeDataProvider,
        showCollapseAll: true
    });

    // Handle checkbox changes
    treeView.onDidChangeCheckboxState(event => {
        for (const [pkg, state] of event.items) {
            treeDataProvider.setChecked(pkg, state === vscode.TreeItemCheckboxState.Checked);
        }
    });

    const refreshCommand = vscode.commands.registerCommand('multi-repo-pm.refresh', () => {
        environmentInfo = null; // Clear cache
        treeDataProvider.refresh();
    });

    const selectAllCommand = vscode.commands.registerCommand('multi-repo-pm.selectAll', () => {
        treeDataProvider.selectAll();
    });

    const deselectAllCommand = vscode.commands.registerCommand('multi-repo-pm.deselectAll', () => {
        treeDataProvider.deselectAll();
    });

    const revealInExplorerCommand = vscode.commands.registerCommand('multi-repo-pm.revealInExplorer', async (pkg: PackageInfo) => {
        if (pkg && pkg.path) {
            const uri = vscode.Uri.file(pkg.path);
            await vscode.commands.executeCommand('revealInExplorer', uri);
        }
    });

    const showVersionsCommand = vscode.commands.registerCommand('multi-repo-pm.showVersions', async () => {
        outputChannel.clear();
        outputChannel.show();
        outputChannel.appendLine('🔍 Detecting environment...\n');
        
        const env = await getEnvironmentInfo();
        
        outputChannel.appendLine('╔════════════════════════════════════════╗');
        outputChannel.appendLine('║       Environment Information          ║');
        outputChannel.appendLine('╠════════════════════════════════════════╣');
        outputChannel.appendLine(`║ Node.js:  ${env.node ? `v${env.node}`.padEnd(28) : 'Not installed'.padEnd(28)} ║`);
        outputChannel.appendLine(`║ npm:      ${env.npm ? `v${env.npm}`.padEnd(28) : 'Not installed'.padEnd(28)} ║`);
        outputChannel.appendLine(`║ Yarn:     ${env.yarn ? `v${env.yarn}`.padEnd(28) : 'Not installed'.padEnd(28)} ║`);
        outputChannel.appendLine(`║ pnpm:     ${env.pnpm ? `v${env.pnpm}`.padEnd(28) : 'Not installed'.padEnd(28)} ║`);
        outputChannel.appendLine(`║ Bun:      ${env.bun ? `v${env.bun}`.padEnd(28) : 'Not installed'.padEnd(28)} ║`);
        outputChannel.appendLine(`║ ncu:      ${env.ncu ? `v${env.ncu}`.padEnd(28) : 'Not installed'.padEnd(28)} ║`);
        outputChannel.appendLine('╚════════════════════════════════════════╝');
        
        if (!env.ncu) {
            outputChannel.appendLine('\n💡 Tip: Install ncu globally with: npm install -g npm-check-updates');
        }
    });

    const findPackageCommand = vscode.commands.registerCommand('multi-repo-pm.findPackage', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        const packageName = await vscode.window.showInputBox({
            prompt: 'Enter the package name to search for',
            placeHolder: 'e.g., lodash, axios, express'
        });

        if (!packageName) {
            return;
        }

        await runCommandOnPackages(selectedPackages, 'ls', [packageName], `Searching for "${packageName}"`);
    });

    const installCommand = vscode.commands.registerCommand('multi-repo-pm.install', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        const extraArgs = await promptForOptionalArgs('install');
        if (extraArgs === undefined) { return; }

        await runCommandOnPackages(selectedPackages, 'install', extraArgs, 'Installing dependencies');
    });

    const ciCommand = vscode.commands.registerCommand('multi-repo-pm.ci', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        const extraArgs = await promptForOptionalArgs('ci');
        if (extraArgs === undefined) { return; }

        await runCommandOnPackages(selectedPackages, 'ci', extraArgs, 'Clean installing dependencies');
    });

    const outdatedCommand = vscode.commands.registerCommand('multi-repo-pm.outdated', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        await runCommandOnPackages(selectedPackages, 'outdated', [], 'Checking for outdated packages');
    });

    const updateCommand = vscode.commands.registerCommand('multi-repo-pm.update', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        const extraArgs = await promptForOptionalArgs('update');
        if (extraArgs === undefined) { return; }

        await runCommandOnPackages(selectedPackages, 'update', extraArgs, 'Updating packages');
    });

    const ncuCommand = vscode.commands.registerCommand('multi-repo-pm.ncu', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        const extraArgs = await promptForOptionalArgs('ncu');
        if (extraArgs === undefined) { return; }

        await runNcuOnPackages(selectedPackages, extraArgs, 'Checking for updates (ncu)');
    });

    const ncuUpgradeCommand = vscode.commands.registerCommand('multi-repo-pm.ncuUpgrade', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        const confirm = await vscode.window.showWarningMessage(
            'This will modify package.json files to use latest versions. Continue?',
            { modal: true },
            'Yes', 'No'
        );

        if (confirm !== 'Yes') {
            return;
        }

        const extraArgs = await promptForOptionalArgs('ncu -u');
        if (extraArgs === undefined) { return; }

        await runNcuOnPackages(selectedPackages, ['-u', ...extraArgs], 'Upgrading package.json (ncu -u)');
    });

    const auditCommand = vscode.commands.registerCommand('multi-repo-pm.audit', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        const extraArgs = await promptForOptionalArgs('audit');
        if (extraArgs === undefined) { return; }

        await runCommandOnPackages(selectedPackages, 'audit', extraArgs, 'Running security audit');
    });

    const runScriptCommand = vscode.commands.registerCommand('multi-repo-pm.runScript', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        const availableScripts = treeDataProvider.getAllScripts();
        
        let scriptName: string | undefined;
        
        if (availableScripts.length > 0) {
            scriptName = await vscode.window.showQuickPick(
                [...availableScripts, '$(edit) Enter custom script...'],
                { placeHolder: 'Select a script to run' }
            );
            
            if (scriptName === '$(edit) Enter custom script...') {
                scriptName = await vscode.window.showInputBox({
                    prompt: 'Enter the script name to run',
                    placeHolder: 'e.g., build, test, start'
                });
            }
        } else {
            scriptName = await vscode.window.showInputBox({
                prompt: 'Enter the script name to run',
                placeHolder: 'e.g., build, test, start'
            });
        }

        if (!scriptName) {
            return;
        }

        await runCommandOnPackages(selectedPackages, 'run', [scriptName], `Running script "${scriptName}"`);
    });

    const customCommand = vscode.commands.registerCommand('multi-repo-pm.customCommand', async () => {
        const selectedPackages = treeDataProvider.getCheckedPackages();
        if (selectedPackages.length === 0) {
            vscode.window.showWarningMessage('No packages selected. Check packages in the Multi-Repo PM view.');
            return;
        }

        const command = await vscode.window.showInputBox({
            prompt: 'Enter the command to run (without package manager prefix)',
            placeHolder: 'e.g., install lodash, run build, ls'
        });

        if (!command) {
            return;
        }

        const parts = command.trim().split(/\s+/);
        const action = parts[0];
        const args = parts.slice(1);

        await runCommandOnPackages(selectedPackages, action, args, `Running "${command}"`);
    });

    // Single package commands (for context menu on tree items)
    const installSingleCommand = vscode.commands.registerCommand('multi-repo-pm.installSingle', async (pkg: PackageInfo) => {
        if (!pkg) { return; }
        const extraArgs = await promptForOptionalArgs('install');
        if (extraArgs === undefined) { return; }
        await runCommandOnPackages([pkg], 'install', extraArgs, 'Installing dependencies');
    });

    const outdatedSingleCommand = vscode.commands.registerCommand('multi-repo-pm.outdatedSingle', async (pkg: PackageInfo) => {
        if (!pkg) { return; }
        await runCommandOnPackages([pkg], 'outdated', [], 'Checking for outdated packages');
    });

    const ncuSingleCommand = vscode.commands.registerCommand('multi-repo-pm.ncuSingle', async (pkg: PackageInfo) => {
        if (!pkg) { return; }
        const extraArgs = await promptForOptionalArgs('ncu');
        if (extraArgs === undefined) { return; }
        await runNcuOnPackages([pkg], extraArgs, 'Checking for updates (ncu)');
    });

    const auditSingleCommand = vscode.commands.registerCommand('multi-repo-pm.auditSingle', async (pkg: PackageInfo) => {
        if (!pkg) { return; }
        await runCommandOnPackages([pkg], 'audit', [], 'Running security audit');
    });

    const runScriptSingleCommand = vscode.commands.registerCommand('multi-repo-pm.runScriptSingle', async (pkg: PackageInfo) => {
        if (!pkg) { return; }
        
        const availableScripts = pkg.scripts;
        let scriptName: string | undefined;
        
        if (availableScripts.length > 0) {
            scriptName = await vscode.window.showQuickPick(
                [...availableScripts, '$(edit) Enter custom script...'],
                { placeHolder: `Select a script to run in ${pkg.name}` }
            );
            
            if (scriptName === '$(edit) Enter custom script...') {
                scriptName = await vscode.window.showInputBox({
                    prompt: 'Enter the script name to run',
                    placeHolder: 'e.g., build, test, start'
                });
            }
        } else {
            scriptName = await vscode.window.showInputBox({
                prompt: 'Enter the script name to run',
                placeHolder: 'e.g., build, test, start'
            });
        }

        if (!scriptName) { return; }
        await runCommandOnPackages([pkg], 'run', [scriptName], `Running script "${scriptName}"`);
    });

    const customCommandSingleCommand = vscode.commands.registerCommand('multi-repo-pm.customCommandSingle', async (pkg: PackageInfo) => {
        if (!pkg) { return; }

        const command = await vscode.window.showInputBox({
            prompt: `Enter command to run in ${pkg.name} (without package manager prefix)`,
            placeHolder: 'e.g., install lodash, run build, ls'
        });

        if (!command) { return; }

        const parts = command.trim().split(/\s+/);
        const action = parts[0];
        const args = parts.slice(1);

        await runCommandOnPackages([pkg], action, args, `Running "${command}"`);
    });

    const openTerminalCommand = vscode.commands.registerCommand('multi-repo-pm.openTerminal', async (pkg: PackageInfo) => {
        if (!pkg) { return; }
        
        const terminal = vscode.window.createTerminal({
            name: pkg.name,
            cwd: pkg.path
        });
        terminal.show();
    });

    const selectOnlyThisCommand = vscode.commands.registerCommand('multi-repo-pm.selectOnlyThis', async (pkg: PackageInfo) => {
        if (!pkg) { return; }
        
        treeDataProvider.deselectAll();
        treeDataProvider.setChecked(pkg, true);
        treeDataProvider.fireCheckboxChange();
    });

    const selectOnlyThisGroupCommand = vscode.commands.registerCommand('multi-repo-pm.selectOnlyThisGroup', async (pkg: PackageInfo) => {
        if (!pkg) { return; }
        
        // Find all packages in the same parent group
        const allPackages = treeDataProvider.getAllPackages();
        const parentGroup = pkg.parent;
        
        treeDataProvider.deselectAll();
        
        if (parentGroup) {
            // Select all in the same parent group
            const groupPackages = allPackages.filter(p => p.parent === parentGroup);
            groupPackages.forEach(p => treeDataProvider.setChecked(p, true));
        } else {
            // No parent, select only this root package and its children
            treeDataProvider.setChecked(pkg, true);
            const collectDescendants = (p: PackageInfo) => {
                p.children.forEach(child => {
                    treeDataProvider.setChecked(child, true);
                    collectDescendants(child);
                });
            };
            collectDescendants(pkg);
        }
        
        treeDataProvider.fireCheckboxChange();
    });

    const deselectOthersCommand = vscode.commands.registerCommand('multi-repo-pm.deselectOthers', async (pkg: PackageInfo) => {
        if (!pkg) { return; }
        
        const allPackages = treeDataProvider.getAllPackages();
        
        // Collect this package and its descendants
        const toKeepSelected = new Set<string>();
        const addDescendants = (p: PackageInfo) => {
            toKeepSelected.add(p.path);
            p.children.forEach(child => addDescendants(child));
        };
        addDescendants(pkg);
        
        // Deselect all others
        allPackages.forEach(p => {
            if (!toKeepSelected.has(p.path)) {
                treeDataProvider.setChecked(p, false);
            }
        });
        
        treeDataProvider.fireCheckboxChange();
    });



    context.subscriptions.push(
        treeView,
        outputChannel,
        refreshCommand,
        selectAllCommand,
        deselectAllCommand,
        revealInExplorerCommand,
        showVersionsCommand,
        findPackageCommand,
        installCommand,
        ciCommand,
        outdatedCommand,
        updateCommand,
        ncuCommand,
        ncuUpgradeCommand,
        auditCommand,
        runScriptCommand,
        customCommand,
        // Single package commands
        installSingleCommand,
        outdatedSingleCommand,
        ncuSingleCommand,
        auditSingleCommand,
        runScriptSingleCommand,
        customCommandSingleCommand,
        openTerminalCommand,
        selectOnlyThisCommand,
        selectOnlyThisGroupCommand,
        deselectOthersCommand
    );
}

async function runCommandOnPackages(
    packages: PackageInfo[],
    action: string,
    args: string[],
    description: string
): Promise<void> {
    const config = vscode.workspace.getConfiguration('multiRepoPM');
    const parallel = config.get<boolean>('parallelExecution', false);
    const additionalArgs = config.get<string>('additionalArgs', '').trim();
    
    const extraArgs = additionalArgs ? additionalArgs.split(/\s+/) : [];

    outputChannel.clear();
    outputChannel.show();
    outputChannel.appendLine(`${description} in ${packages.length} package(s)...`);
    outputChannel.appendLine(`Mode: ${parallel ? 'Parallel' : 'Sequential'}\n`);

    if (parallel) {
        await Promise.all(packages.map(pkg => runCommand(pkg, action, [...args, ...extraArgs])));
    } else {
        for (const pkg of packages) {
            await runCommand(pkg, action, [...args, ...extraArgs]);
        }
    }
    
    outputChannel.appendLine('\n' + '═'.repeat(60));
    outputChannel.appendLine('✨ All operations completed');
}

async function runCommand(pkg: PackageInfo, action: string, args: string[]): Promise<void> {
    const { cmd, args: fullArgs } = getCommand(pkg.packageManager, action, args);
    
    outputChannel.appendLine(`${'─'.repeat(60)}`);
    outputChannel.appendLine(`📦 ${pkg.name} (${pkg.packageManager})`);
    outputChannel.appendLine(`${'─'.repeat(60)}`);
    outputChannel.appendLine(`> ${cmd} ${fullArgs.join(' ')}`);
    outputChannel.appendLine(`📁 ${pkg.path}\n`);

    return new Promise((resolve) => {
        const proc = cp.spawn(cmd, fullArgs, {
            cwd: pkg.path,
            shell: true
        });

        proc.stdout.on('data', (data) => {
            outputChannel.append(data.toString());
        });

        proc.stderr.on('data', (data) => {
            outputChannel.append(data.toString());
        });

        proc.on('close', (code) => {
            if (code !== 0) {
                outputChannel.appendLine(`\n⚠️ Exited with code ${code}`);
            } else {
                outputChannel.appendLine(`\n✅ Success`);
            }
            outputChannel.appendLine('');
            resolve();
        });

        proc.on('error', (err) => {
            outputChannel.appendLine(`\n❌ Error: ${err.message}`);
            resolve();
        });
    });
}

async function runNcuOnPackages(
    packages: PackageInfo[],
    args: string[],
    description: string
): Promise<void> {
    const config = vscode.workspace.getConfiguration('multiRepoPM');
    const parallel = config.get<boolean>('parallelExecution', false);

    outputChannel.clear();
    outputChannel.show();
    outputChannel.appendLine(`${description} in ${packages.length} package(s)...`);
    outputChannel.appendLine(`Mode: ${parallel ? 'Parallel' : 'Sequential'}\n`);

    if (parallel) {
        await Promise.all(packages.map(pkg => runNcu(pkg, args)));
    } else {
        for (const pkg of packages) {
            await runNcu(pkg, args);
        }
    }
    
    outputChannel.appendLine('\n' + '═'.repeat(60));
    outputChannel.appendLine('✨ All operations completed');
}

async function runNcu(pkg: PackageInfo, args: string[]): Promise<void> {
    outputChannel.appendLine(`${'─'.repeat(60)}`);
    outputChannel.appendLine(`📦 ${pkg.name}`);
    outputChannel.appendLine(`${'─'.repeat(60)}`);
    outputChannel.appendLine(`> ncu ${args.join(' ')}`);
    outputChannel.appendLine(`📁 ${pkg.path}\n`);

    return new Promise((resolve) => {
        const proc = cp.spawn('ncu', args, {
            cwd: pkg.path,
            shell: true
        });

        proc.stdout.on('data', (data) => {
            outputChannel.append(data.toString());
        });

        proc.stderr.on('data', (data) => {
            outputChannel.append(data.toString());
        });

        proc.on('close', (code) => {
            if (code !== 0 && code !== 1) { // ncu returns 1 when updates are available
                outputChannel.appendLine(`\n⚠️ Exited with code ${code}`);
            } else {
                outputChannel.appendLine(`\n✅ Done`);
            }
            outputChannel.appendLine('');
            resolve();
        });

        proc.on('error', (err) => {
            outputChannel.appendLine(`\n❌ Error: ${err.message}`);
            outputChannel.appendLine('💡 Make sure ncu is installed: npm install -g npm-check-updates');
            resolve();
        });
    });
}

export function deactivate() {}
