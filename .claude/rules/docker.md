---
paths:
  - "**/Dockerfile"
  - "docker-compose.yml"
  - ".dockerignore"
  - "src/Host/App.AppHost/**"
---

# Docker

How images, containers and volumes are made, reused and cleaned on a developer's machine. Read before you build an
image, start containers or clean up Docker. Several worktrees and agents share one Docker, so whatever a task leaves
behind stays on the disk of everyone who works here.

## Images

- Build the app's images with `docker compose build`, or with `docker build` as the pipeline does. Never pull or pin
  `latest`: every image has a version, and in a Dockerfile or `docker-compose.yml` also a digest.
- Every Dockerfile restores before it copies the code: the stage `projects` keeps only the `*.csproj`, `*.props` and
  `*.targets` files, so a change to the code reuses the restore layer. The NuGet and npm download caches are BuildKit
  cache mounts (`nuget-http`, `npm`), so a version bump downloads only what changed. Keep that shape when you add a
  project, a stage or an image.
- A one-off image (a smoke test, a trial build) is tagged `tl-tmp-<topic>`, or built with
  `docker compose -p tl-tmp-<topic> build` so its images are named `tl-tmp-<topic>-*`. Remove it with `docker rmi` when
  the task ends. Never build a one-off image under the app's own names (`tl-product-saas-*`): they belong to the copy
  the user runs.

- The runtime image is `aspnet:...-chiseled`: no ICU. Every host under `src/Host` therefore runs with `InvariantGlobalization`
  and `PredefinedCulturesOnly=false` (`src/Host/Directory.Build.props`; `HostGlobalizationTests` guards it). The second
  setting is needed so `LocalizationOptions:Languages` tags such as `en-US` can be created; without it the migrator exits at startup.
- Server-side sorting and formatting are consequently invariant. If server-side Slovenian collation or formatting is ever
  needed, switch the runtime image to `-chiseled-extra` (it ships ICU) and drop `InvariantGlobalization`.

## Containers

- Start the local infrastructure with the AppHost (`dotnet run --project src/Host/App.AppHost`) or the compose project,
  never with a plain `docker run`.
- The AppHost's persistent containers have fixed names with the product's name, the `name:` of `docker-compose.yml`
  (`tl-product-saas-postgres`, `-redis`, `-storage`, `-pgadmin`, `-redis-insight`; `AppHost.cs`), and the compose
  project label, so Docker Desktop groups them with the product; `docker compose down` leaves them. The main clone and
  every worktree reuse the same containers, volumes and ports (`ports.json`), so one AppHost of a product runs at a
  time: stop the one that runs before you start another.
- Integration tests start their own containers with Testcontainers and remove them at the end (Ryuk). Never stop the
  Ryuk container.

## Volumes

- Named volumes hold the local data: `tl-product-saas-postgres-data`, `-redis-data` and `-storage-data` (the AppHost), and
  `tl-product-saas_postgres` and `tl-product-saas_storage` (compose). Delete one, drop its database, or run
  `docker compose down -v`, only when the user asks for it.

## Cleaning up

- When a worktree is removed, also remove the `tl-tmp-*` images its tasks built.
- When Docker takes too much disk (`docker system df`), remove only what nothing uses and nothing names:

  ```sh
  docker builder prune -f --filter until=168h   # build cache older than 7 days; the cache mounts go too
  docker image prune -f                         # untagged images only
  docker volume prune -f                        # unused volumes without a name only
  ```

  Never add `--all` to `docker volume prune`, and never run `docker system prune --volumes`: both delete named volumes,
  the local databases among them. Removing a tagged image (`docker rmi`) is fine when nothing runs it; it is pulled or
  built again when needed.
