# Multi-Repo Package Manager

A VS Code extension for running package manager operations (npm/yarn/pnpm/bun) across multiple packages in your workspace. Automatically discovers all packages (including monorepo setups), detects the correct package manager, and provides a tree view with checkbox selection for batch operations.

## Features

- **Auto-Detect Package Manager**: Detects npm, yarn, pnpm, or bun from lock files
- **Automatic Package Discovery**: Scans your workspace for all valid `package.json` files, including nested packages in monorepos
- **Tree View with Checkboxes**: Hierarchical view of all packages with checkbox selection
- **Batch Commands**: Run commands across multiple selected packages (sequential or parallel)
- **Smart Monorepo Support**: Detects packages in nested directories and reads workspace configurations
- **Context Menu Actions**: Right-click any package for quick actions
- **Inline Action Icons**: Hover over packages to see quick action buttons
- **Optional Arguments**: Optionally add custom arguments before running commands
- **ncu Integration**: Check for updates with npm-check-updates

### Available Commands

| Command | Description |
|---------|-------------|
| **Find Package** | Search for a specific dependency across selected packages |
| **Install** | Run install in all selected packages |
| **Clean Install (ci)** | Fresh install from lock file |
| **Check Outdated** | Show outdated packages |
| **Update Packages** | Update dependencies to allowed versions |
| **Check Updates (ncu)** | Show latest versions available (requires npm-check-updates) |
| **Upgrade package.json (ncu -u)** | Update package.json to latest versions |
| **Security Audit** | Run security audit |
| **Run Script** | Run npm scripts (shows available scripts to pick from) |
| **Run Custom Command** | Run any custom command |
| **Show Environment Info** | Display installed versions of node, npm, yarn, pnpm, bun, ncu |
| **Refresh Packages** | Rescan the workspace for packages |
| **Select All / Deselect All** | Toggle all package selections |

### Context Menu Actions (Right-click on package)

- **Install** - Run install on single package
- **Check Outdated** - See outdated dependencies
- **Check Updates (ncu)** - Run npm-check-updates
- **Security Audit** - Run audit
- **Run Script** - Pick from available scripts
- **Run Custom Command** - Any command
- **Open Terminal Here** - Opens a terminal in that package folder

### How It Works

1. Open the **Multi-Repo PM** view in the Activity Bar (package icon)
2. The extension automatically discovers all packages in your workspace
3. Use checkboxes to select/deselect packages
4. Click command icons in the view title bar, or right-click packages for context menu
5. Optionally add extra arguments when prompted (press Enter to skip)
6. View output in the "Multi-Repo PM" output channel
7. Click any package to reveal it in Explorer

## Requirements

- Node.js installed and available in PATH
- One of: npm, yarn, pnpm, or bun
- A workspace with one or more `package.json` files
- (Optional) npm-check-updates for ncu commands: `npm install -g npm-check-updates`

## Extension Settings

| Setting | Default | Description |
|---------|---------|-------------|
| `multiRepoPM.preferredPackageManager` | `auto` | Force a specific package manager or auto-detect from lock files |
| `multiRepoPM.parallelExecution` | `false` | Run commands in parallel across packages (faster but mixed output) |
| `multiRepoPM.showVersionInfo` | `true` | Show package version in tree view |
| `multiRepoPM.additionalArgs` | `""` | Additional arguments to pass to all commands |
| `multiRepoPM.promptForArgs` | `true` | Show optional prompt for additional arguments before running commands |

## Local Development

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or higher recommended)
- [Visual Studio Code](https://code.visualstudio.com/)

### Setup

1. Clone or download this extension:
   ```bash
   git clone <repository-url>
   cd multi-repo-pm
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Compile the extension:
   ```bash
   npm run compile
   ```

### Running Locally

1. Open the extension folder in VS Code
2. Press `F5` to launch the Extension Development Host
3. In the new VS Code window, open a workspace with npm packages
4. Click the **Multi-Repo PM** icon in the Activity Bar to see discovered packages

### Development Commands

| Command | Description |
|---------|-------------|
| `npm run compile` | Compile the extension once |
| `npm run watch` | Compile and watch for changes |
| `npm run lint` | Run ESLint |
| `npm run package` | Create production build |

### Debugging

1. Set breakpoints in `src/extension.ts`
2. Press `F5` to start debugging
3. The Extension Development Host will pause at breakpoints

### Building a VSIX Package

To create a distributable `.vsix` file:

```bash
npm install -g @vscode/vsce
vsce package
```

This creates `multi-repo-pm-0.1.0.vsix` which can be installed via:
- VS Code: Extensions → `...` menu → "Install from VSIX..."
- Command line: `code --install-extension multi-repo-pm-0.1.0.vsix`

## Package Manager Detection

The extension automatically detects the package manager by looking for lock files:

| Lock File | Package Manager |
|-----------|-----------------|
| `bun.lockb` | bun |
| `pnpm-lock.yaml` | pnpm |
| `yarn.lock` | yarn |
| `package-lock.json` | npm |

For monorepos, it checks parent directories for lock files. You can also force a specific package manager in settings.

## Valid Package Detection

The extension filters out invalid `package.json` files (like React Native app.json-style files). A valid package must have at least one of:
- `version`
- `dependencies`
- `devDependencies`
- `peerDependencies`
- `scripts`

## Known Issues

- Very large workspaces with many packages may take a moment to scan
- ncu commands require npm-check-updates to be installed globally

## Release Notes

### 0.1.0

Major update:
- Renamed to Multi-Repo Package Manager
- Auto-detect package manager (npm/yarn/pnpm/bun)
- Added ncu (npm-check-updates) integration
- Context menu actions on individual packages
- Inline action icons on hover
- Optional arguments prompt before commands
- Open terminal in package directory
- Click package to reveal in Explorer
- Environment info command showing installed tools
- New commands: ci, outdated, update, audit, run script
- Settings for parallel execution, preferred PM, etc.
- Filter out invalid package.json files

### 0.0.1

Initial release:
- Automatic package discovery
- Tree view with checkbox multi-selection
- npm ls and npm install commands
- Monorepo support (workspaces, nested packages)

---

**Enjoy!**
