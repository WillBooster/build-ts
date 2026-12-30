import fs from 'node:fs';
import path from 'node:path';

import type { OutputOptions, Plugin } from 'rolldown';
import type { PackageJson } from 'type-fest';

/** Writes every module to a file of its own whose path does not depend on where packages are installed. */
export function createPreservedModuleOptions(
  packageDirPath: string,
  outDirPath: string,
  extension: string
): OutputOptions {
  const repositoryDirPath = findRepositoryDirPath(fs.realpathSync(packageDirPath));
  return {
    entryFileNames: ({ facadeModuleId, name }) => {
      if (!facadeModuleId || !path.isAbsolute(facadeModuleId)) return `[name]${extension}`;

      const bundledPath = getBundledPath(facadeModuleId);
      if (bundledPath) return `_bundled/${removeSourceExtension(bundledPath)}${extension}`;

      const relativePath = path.relative(repositoryDirPath, facadeModuleId);
      if (relativePath.startsWith('../')) {
        throw new Error(
          `Cannot bundle ${facadeModuleId}: it is outside the repository (${repositoryDirPath}), so the output would depend on this machine. Install its package from a registry, or move it into the repository.`
        );
      }
      // A package store outside the repository makes the bundler name files relative to a directory above it.
      return name.split('/').length > relativePath.split('/').length
        ? `${removeSourceExtension(relativePath)}${extension}`
        : `[name]${extension}`;
    },
    plugins: [bundledPathCommentPlugin()],
    preserveModules: true,
    preserveModulesRoot: path.join(packageDirPath, 'src'),
    sourcemapPathTransform: (source, sourcemapPath) => {
      const sourcemapDirPath = path.dirname(sourcemapPath);
      const bundledPath = getBundledPath(path.resolve(sourcemapDirPath, source));
      return bundledPath
        ? path.join(path.relative(sourcemapDirPath, outDirPath), '..', 'node_modules', bundledPath)
        : source;
    },
  };
}

function findRepositoryDirPath(packageDirPath: string): string {
  let workspaceDirPath: string | undefined;
  for (let dirPath = packageDirPath; dirPath !== path.dirname(dirPath); dirPath = path.dirname(dirPath)) {
    if (fs.existsSync(path.join(dirPath, '.git'))) return dirPath;
    // Container builds often leave out `.git`.
    if (readPackageJsonIfExists(dirPath)?.workspaces) workspaceDirPath ??= dirPath;
  }
  return workspaceDirPath ?? packageDirPath;
}

/** Returns `<name>@<version>/<path in the package>` for a module of an installed package. */
function getBundledPath(modulePath: string): string | undefined {
  const [dirPath, name] = /^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)(?=\/)/.exec(modulePath) ?? [];
  if (!dirPath) return undefined;

  // Packages may contain a `node_modules` directory with files only, written by bundlers that preserve modules.
  const version = readPackageJsonIfExists(dirPath)?.version;
  return `${name}${version ? `@${version}` : ''}/${path.relative(dirPath, modulePath)}`;
}

function readPackageJsonIfExists(dirPath: string): PackageJson | undefined {
  const packageJsonPath = path.join(dirPath, 'package.json');
  return fs.existsSync(packageJsonPath) ? JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) : undefined;
}

function removeSourceExtension(filePath: string): string {
  return filePath.replace(/\.[cm]?[jt]sx?$/, '');
}

// The bundler starts each module with a comment that holds its path relative to the working directory.
function bundledPathCommentPlugin(): Plugin {
  return {
    name: 'bundled-path-comment',
    renderChunk(code, { facadeModuleId }) {
      const bundledPath = facadeModuleId && getBundledPath(facadeModuleId);
      if (!bundledPath) return undefined;

      const comment = `// ${path.relative(process.cwd(), facadeModuleId)}\n`;
      // The null map tells the bundler that the positions stay valid; without it, the bundler warns about a broken map.
      return { code: code.replace(comment, () => `// ${bundledPath}\n`), map: null };
    },
  };
}
