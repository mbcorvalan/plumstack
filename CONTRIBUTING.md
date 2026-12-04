# Contributing to Plumstack

Thanks for helping. This guide covers working on the generator, keeping its dependencies current and releasing a new version. To report a security problem, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## Setup

You need Node.js 24 (see `.nvmrc`), pnpm 10 (`corepack enable pnpm`) and Docker.

```bash
git clone https://github.com/mbcorvalan/plumstack.git
cd plumstack
pnpm install
```

## How the generator works

| Path | What it is |
| --- | --- |
| `src/` | The CLI: options and prompts (`cli.ts`), project name checks, generation (`generate-project.ts`), install and git (`post-setup.ts`) |
| `templates/base/` | Files every project gets |
| `templates/api-fastify/`, `templates/api-express/` | The API adapter for each `--stack` |
| `templates/example/` | The contacts example (left out with `--minimal`) |
| `templates/claude/`, `templates/claude-example/` | The Claude integration (`--claude`), and its part that needs the example |
| `templates/lockfiles/` | One `pnpm-lock.yaml` per stack and Claude combination, copied into each project |
| `scripts/` | `pnpm lockfiles` and `pnpm verify` |

A project is built from fragments, in order: base → API → example → claude → claude-example. Inside them:

- `*.merge` files are JSON, deep-merged into the file of the same name.
- `*.append` files are added to the end of the file of the same name.
- `// if:example … // end:example` (and `<!-- if:minimal -->` in Markdown) keep or drop a block per variant.
- `_gitignore` becomes `.gitignore` (npm would drop a `.gitignore` from the package).
- `__PROJECT_NAME__` and `__API_FRAMEWORK__` are replaced in every file.

## Checks

```bash
pnpm typecheck && pnpm test   # the generator: templates, CLI, a snapshot of every variant's files
pnpm verify                   # every variant for real (see below); add --variant <name> for one
```

`pnpm verify` packs the CLI like npm would, generates each variant, installs it, runs migrations, `pnpm check`, an HTTP smoke test and the Playwright tests. With `--docker` it also builds and runs the production images, and with `--scan` it scans them with Trivy. It uses port 5432, so stop any other PostgreSQL first.

CI runs `pnpm test` on Linux and Windows and `pnpm verify` for all eight variants, on both systems. The required check on pull requests is **All checks passed**.

To try your changes by hand, run the CLI from source in the folder where you want the project (Node 24 runs the TypeScript directly):

```bash
node path/to/plumstack/src/cli.ts my-app
```

Every CI run also uploads the packed package as the `create-plumstack-package` artifact: `npm exec --package=<path to .tgz> -- create-plumstack my-app`.

When you add, remove or rename a template file, update the snapshots with `pnpm exec vitest run -u` and check the diff: it is the reviewed list of files each variant gets.

## Changing template dependencies

Dependencies are pinned to exact versions. After you change any `package.json` (or `*.merge`) under `templates/`:

```bash
pnpm lockfiles   # regenerates templates/lockfiles/*.yaml; only what changed is resolved again
pnpm verify --variant fastify --variant express-claude
```

Commit the lockfiles with the change. CI fails with "templates/lockfiles is out of date" if you forget.

## Dependency updates (Dependabot)

`.github/dependabot.yml` opens pull requests every Monday. New releases wait 7 days first, so a broken or compromised version is usually caught before it gets here.

- **Generator tools and GitHub Actions:** CI tests them. Merge when it's green. When an action changes, update the same action in `templates/base/.github/workflows/ci.yml` to the same commit (a test checks this).
- **Template dependencies** (one pull request per dependency, across every template): Dependabot can't update `templates/lockfiles/`, so CI fails until you refresh them on the branch:

  ```bash
  gh pr checkout <number>
  pnpm lockfiles
  git commit -am "Refresh template lockfiles" && git push
  ```

  For a major update, read its release notes, generate a project and try it: the templates may need changes too.
- **Not covered by Dependabot:** `@anthropic-ai/sdk` in `templates/claude/apps/api/package.json.merge`, and the Node.js version. For Node, change `.nvmrc`, `engines`, `NODE_IMAGE` in the `Dockerfile` and the Dev Container image together (in the generator and in `templates/base/`); a test checks that the template's ones match.

## Releasing

Releases are published to npm by `.github/workflows/release.yml` through npm trusted publishing: no npm token exists anywhere.

1. Update `version` in `package.json` (semver: patch for fixes, minor for new features; we're in 0.x, so breaking changes go in minor versions).
2. Add a `## [x.y.z] - YYYY-MM-DD` section at the top of `CHANGELOG.md`, and its link at the bottom.
3. Commit, push to `main` and wait for CI to pass.
4. Tag it: `git tag -a vx.y.z -m "create-plumstack x.y.z" && git push origin vx.y.z`.
5. Approve the deployment: the run waits in the `npm` environment for a maintainer (Actions → the Release run → Review deployments).

The workflow refuses to publish if the tag doesn't match `package.json`, the commit isn't on `main`, the changelog entry is missing or CI hasn't passed. It publishes with provenance and creates the GitHub release from the changelog.

Afterwards, check that `pnpm create plumstack@latest my-app` works from an empty folder.
