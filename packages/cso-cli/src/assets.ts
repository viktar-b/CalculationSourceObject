import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  DocumentPreparationError,
  type ExecutionPayload,
  type ResolvedAsset,
  ResolvedAssetSchema,
} from '@cs-object/core';
import { assertContainedPath } from './path-containment.ts';

export const sha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

export function resolveProjectRoot(
  sourcePath: string,
  projectRoot?: string,
): string {
  const entryPath = realpathSync(sourcePath);
  if (projectRoot === undefined) return dirname(entryPath);
  const root = realpathSync(projectRoot);
  if (!statSync(root).isDirectory())
    throw new Error('Project root must be a directory');
  assertContainedPath(root, entryPath, 'Entry source', 'the project root');
  return root;
}

export function captureAssetsFromRoot(
  assetRoot: string,
  execution: ExecutionPayload,
  containmentLabel = 'the project root',
): ResolvedAsset[] {
  if (execution.assets.length === 0) return [];
  const root = realpathSync(assetRoot);
  if (!statSync(root).isDirectory()) {
    throw new Error('Asset root must be a directory');
  }
  const captures = new Map<string, Buffer>();
  return execution.assets.map((asset) => {
    try {
      const path = realpathSync(
        resolve(root, dirname(asset.moduleId), asset.path),
      );
      assertContainedPath(root, path, 'Asset', containmentLabel);
      if (!statSync(path).isFile())
        throw new Error('Asset is not a regular file');
      let bytes = captures.get(path);
      if (!bytes) {
        bytes = readFileSync(path);
        captures.set(path, bytes);
      }
      if (sha256(bytes) !== asset.sha256)
        throw new Error('Asset bytes changed since Python capture');
      const png = bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      if (asset.mediaType === 'image/png' && !png)
        throw new Error('Declared PNG has the wrong media signature');
      if (asset.mediaType === 'image/jpeg' && !jpeg)
        throw new Error('Declared JPEG has the wrong media signature');
      if (asset.mediaType === 'image/svg+xml') {
        const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        const xmlDecl = /^<\?xml[ \t\r\n][^?]*\?>/;
        const svgProlog =
          /^(?:[ \t\r\n]|<!--(?:[^-]|-(?!-))*-->)*<svg[ \t\r\n>]/;
        const body = xml.replace(xmlDecl, '');
        if (
          png ||
          jpeg ||
          /<!DOCTYPE|<!ENTITY/i.test(xml) ||
          body.includes('<?') ||
          !svgProlog.test(body)
        )
          throw new Error(
            'SVG requires UTF-8 SVG markup without document types or entities',
          );
      }
      return ResolvedAssetSchema.parse({
        asset,
        dataUrl: `data:${asset.mediaType};base64,${bytes.toString('base64')}`,
      });
    } catch (error) {
      throw new DocumentPreparationError([
        {
          code: 'ASSET_CAPTURE_FAILED',
          stage: 'document',
          message: `${asset.moduleId}:${asset.path}: ${error instanceof Error ? error.message : String(error)}`,
        },
      ]);
    }
  });
}

export function captureAssets(
  sourcePath: string,
  execution: ExecutionPayload,
  projectRoot?: string,
): ResolvedAsset[] {
  const root = resolveProjectRoot(sourcePath, projectRoot);
  return captureAssetsFromRoot(
    root,
    execution,
    projectRoot === undefined
      ? 'the entry source directory'
      : 'the project root',
  );
}
