# Security policy

## Reporting a vulnerability

Please **don't open a public issue** for security problems. Report them privately:

1. Go to the [Security tab](https://github.com/mbcorvalan/plumstack/security) of this repository.
2. Click **Report a vulnerability** and describe the problem. Include steps to reproduce it if you can.

Only the maintainers can see the report. You'll get a reply within a week, and we'll keep you updated until there's a fix. Once a fix is released, you'll be credited in the advisory unless you'd rather stay anonymous.

## What's in scope

- The `create-plumstack` CLI: generating files, validating project names, writing to disk, and the optional install and git steps.
- The code it generates: the web app, the APIs, the database access, the Docker images, the CI workflow and the default configuration. A weakness there ends up in every project created with it.

Problems in third-party packages (Next.js, Fastify, Express, Prisma…) should go to those projects. If the generated configuration makes such a problem worse, report it here too.

## Supported versions

Fixes go into the latest release. Projects that were already generated don't update themselves: the advisory explains what to change in an existing project.
