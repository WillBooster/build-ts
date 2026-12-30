import fs from 'node:fs';
import path from 'node:path';

import type { OutputOptions, Plugin } from 'rolldown';
import type { PackageJson } from 'type-fest';

/**
 * The bundler names a preserved module after its location relative to the common ancestor of all modules. A package
 * manager's store therefore puts bundled packages below `node_modules`, where Node ignores the library's
 * `"type": "module"`, or, for a store outside the project, below the home directory of the build machine.
 */
export function createPreservedModuleOptions(
  packageDirPath: string,
  outDirPath: string,
  extension: string,
  minify: boolean | undefined
): OutputOptions {
  // The bundler reports real paths.
  const realPackageDirPath = fs.realpathSync(packageDirPath);
  return {
    entryFileNames: ({ facadeModuleId, name }) => {
      if (!facadeModuleId || !path.isAbsolute(facadeModuleId)) return `[name]${extension}`;

      const bundledPath = getBundledPath(realPackageDirPath, facadeModuleId);
      if (bundledPath) return `_bundled/${toChunkName(bundledPath)}${extension}`;

      // A bundled package outside the project turns the names of the library's files outside `src` into longer paths.
      const relativePath = toPosixPath(path.relative(realPackageDirPath, facadeModuleId));
      return name.split('/').length > relativePath.split('/').length
        ? `${toChunkName(relativePath)}${extension}`
        : `[name]${extension}`;
    },
    // Minification removes the comments by itself.
    plugins: minify ? [] : [bundledPathCommentPlugin(realPackageDirPath)],
    preserveModules: true,
    preserveModulesRoot: path.join(realPackageDirPath, 'src'),
    // The default depends on whether the real path contains `node_modules`.
    sourcemapIgnoreList: (source, sourcemapPath) =>
      getBundledPath(realPackageDirPath, path.resolve(path.dirname(sourcemapPath), source)) !== undefined,
    sourcemapPathTransform: (source, sourcemapPath) => {
      const sourcemapDirPath = path.dirname(sourcemapPath);
      const sourcePath = path.resolve(sourcemapDirPath, source);
      const bundledPath = getBundledPath(realPackageDirPath, sourcePath);
      if (bundledPath) {
        return toPosixPath(path.join(path.relative(sourcemapDirPath, outDirPath), '..', 'node_modules', bundledPath));
      }

      // The output directory may be reached through a symlink, so relate it to the package directory as given: a path
      // to the real location would lead through the root directory.
      return toPosixPath(
        path.relative(sourcemapDirPath, path.join(packageDirPath, path.relative(realPackageDirPath, sourcePath)))
      );
    },
  };
}

/** Returns `<name>@<version>/<path in the package>` for a module that belongs to another package. */
function getBundledPath(nativePackageDirPath: string, nativeModulePath: string): string | undefined {
  const packageDirPath = toPosixPath(nativePackageDirPath);
  const modulePath = toPosixPath(nativeModulePath);
  const bundledPackage = findInstalledPackage(packageDirPath, modulePath) ?? findLinkedPackage(packageDirPath, modulePath);
  if (!bundledPackage) return undefined;

  const { dirPath, name, version } = bundledPackage;
  return `${name}${version ? `@${version}` : ''}/${toPosixPath(path.relative(dirPath, modulePath))}`;
}

interface BundledPackage {
  dirPath: string;
  name: string;
  version?: string;
}

// The location decides here because packages may have subdirectories with a named package.json (e.g. preact/hooks).
function findInstalledPackage(packageDirPath: string, modulePath: string): BundledPackage | undefined {
  const [dirPath, installedName] = /^.*\/node_modules\/((?:@[^/]+\/)?[^/.@][^/]*)(?=\/)/.exec(modulePath) ?? [];
  // The library itself may be below `node_modules`.
  if (!dirPath || !installedName || `${packageDirPath}/`.startsWith(`${dirPath}/`)) return undefined;

  const { name = installedName, version } = readPackageJsonIfExists(dirPath) ?? {};
  return { dirPath, name, version };
}

function findLinkedPackage(packageDirPath: string, modulePath: string): BundledPackage | undefined {
  // `src` may contain package.json files of its own, such as templates.
  if (modulePath.startsWith(`${packageDirPath}/src/`)) return undefined;

  let unnamedPackage: BundledPackage | undefined;
  let dirPath = path.dirname(modulePath);
  for (; dirPath !== packageDirPath && dirPath !== path.dirname(dirPath); dirPath = path.dirname(dirPath)) {
    const packageJson = readPackageJsonIfExists(dirPath);
    if (!packageJson) continue;

    const { name = path.basename(dirPath), version } = packageJson;
    // Packages may have subdirectories with a package.json that only sets `type`.
    if (packageJson.name || version) return { dirPath, name, version };
    unnamedPackage ??= { dirPath, name };
  }
  // Paths inside the project do not depend on the machine.
  return dirPath === packageDirPath ? undefined : unnamedPackage;
}

function readPackageJsonIfExists(dirPath: string): PackageJson | undefined {
  const packageJsonPath = path.join(dirPath, 'package.json');
  return fs.existsSync(packageJsonPath) ? JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) : undefined;
}

function toPosixPath(filePath: string): string {
  return filePath.replaceAll(path.sep, '/');
}

function toChunkName(filePath: string): string {
  // The bundler replaces these characters only in names it computes itself. Left in, brackets would act as placeholders
  // and `#` would end the path in an import.
  return filePath.replace(/\.[cm]?[jt]sx?$/, '').replaceAll(/["#$%&*+,:;<=>?[\]^`{|}]/g, '_');
}

// The bundler starts each module with a comment that holds its path relative to the working directory.
function bundledPathCommentPlugin(packageDirPath: string): Plugin {
  return {
    name: 'bundled-path-comment',
    renderChunk(code, { facadeModuleId }) {
      const bundledPath = facadeModuleId && getBundledPath(packageDirPath, facadeModuleId);
      if (!bundledPath) return undefined;

      const comment = `// ${toPosixPath(path.relative(packageDirPath, facadeModuleId))}\n`;
      // The null map tells the bundler that the positions stay valid; without it, the bundler warns about a broken map.
      return { code: code.replace(comment, () => `// ${bundledPath}\n`), map: null };
    },
  };
}
