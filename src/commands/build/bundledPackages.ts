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
  extension: string,
  minify: boolean | undefined
): OutputOptions {
  // The bundler reports real paths.
  const realPackageDirPath = fs.realpathSync(packageDirPath);
  return {
    entryFileNames: ({ facadeModuleId, name }) => {
      if (!facadeModuleId || !path.isAbsolute(facadeModuleId)) return `[name]${extension}`;

      const bundledPath = getBundledPath(realPackageDirPath, facadeModuleId);
      if (bundledPath) return `_bundled/${removeSourceExtension(bundledPath)}${extension}`;

      // A bundled package outside the project turns the names of the library's files outside `src` into longer paths.
      const relativePath = path.relative(realPackageDirPath, facadeModuleId);
      return name.split('/').length > relativePath.split(path.sep).length
        ? `${removeSourceExtension(relativePath)}${extension}`
        : `[name]${extension}`;
    },
    // Minification removes the comments by itself.
    plugins: minify ? [] : [bundledPathCommentPlugin(realPackageDirPath)],
    preserveModules: true,
    preserveModulesRoot: path.join(realPackageDirPath, 'src'),
    sourcemapPathTransform: (source, sourcemapPath) => {
      const sourcemapDirPath = path.dirname(sourcemapPath);
      const sourcePath = path.resolve(sourcemapDirPath, source);
      const bundledPath = getBundledPath(realPackageDirPath, sourcePath);
      // The output directory may be reached through a symlink, so relate it to the package directory as given: a path
      // to the real location would lead through the root directory.
      return path.relative(
        sourcemapDirPath,
        path.join(
          packageDirPath,
          bundledPath ? path.join('node_modules', bundledPath) : path.relative(realPackageDirPath, sourcePath)
        )
      );
    },
  };
}

/** Returns `<name>@<version>/<path in the package>` for a module that belongs to another package. */
function getBundledPath(packageDirPath: string, modulePath: string): string | undefined {
  // `src` may contain package.json files of its own, such as templates.
  if (modulePath.startsWith(path.join(packageDirPath, 'src', path.sep))) return undefined;

  let dirPath = path.dirname(modulePath);
  for (; dirPath !== packageDirPath && dirPath !== path.dirname(dirPath); dirPath = path.dirname(dirPath)) {
    const packageJsonPath = path.join(dirPath, 'package.json');
    if (!fs.existsSync(packageJsonPath)) continue;

    const { name, version }: PackageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    // Packages may contain further package.json files that only set `type`.
    if (!name) continue;

    return `${name}${version ? `@${version}` : ''}/${path.relative(dirPath, modulePath)}`;
  }
  return undefined;
}

function removeSourceExtension(filePath: string): string {
  return filePath.replace(/\.[cm]?[jt]sx?$/, '');
}

// The bundler starts each module with a comment that holds its path relative to the working directory.
function bundledPathCommentPlugin(packageDirPath: string): Plugin {
  return {
    name: 'bundled-path-comment',
    renderChunk(code, { facadeModuleId }) {
      const bundledPath = facadeModuleId && getBundledPath(packageDirPath, facadeModuleId);
      if (!bundledPath) return undefined;

      const comment = `// ${path.relative(packageDirPath, facadeModuleId)}\n`;
      // The null map tells the bundler that the positions stay valid; without it, the bundler warns about a broken map.
      return { code: code.replace(comment, () => `// ${bundledPath}\n`), map: null };
    },
  };
}
