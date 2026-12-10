# The migrator image, the init container of the api app. Stage 1 publishes the
# migrator with the .NET SDK. Stage 2 is the same chiseled runtime and non-root
# user as the api image. It applies every module's migrations and the seed data
# under a Postgres advisory lock, and the demo data where SEED_DEMO is true,
# then exits. The build context is the repository root.

# Only the files dotnet restore reads, at their paths. This stage runs on every change, but its result changes
# only when a project or props file does, so the restore layer of the build stage stays cached.
FROM mcr.microsoft.com/dotnet/sdk:11.0.101-resolute@sha256:6a14ece77c00a311b43289dd63ba7ae5aec70242374648fb9c32e629a1434f7d AS projects
WORKDIR /repo
COPY src/ src/
RUN find src -type f ! -name '*.csproj' ! -name '*.props' ! -name '*.targets' -delete

FROM mcr.microsoft.com/dotnet/sdk:11.0.101-resolute@sha256:6a14ece77c00a311b43289dd63ba7ae5aec70242374648fb9c32e629a1434f7d AS build
WORKDIR /repo
COPY global.json nuget.config ./
COPY --from=projects /repo/src src/
# The Trislab packages come from GitHub Packages (nuget.config). The token is a BuildKit secret, never part of
# a layer: `docker build --secret id=packages,env=PACKAGES_TOKEN` (ci / ci and docker compose do).
# The NuGet download cache is a BuildKit cache mount: it outlives the layers, so a changed project file
# downloads only the packages that changed. The packages themselves stay in the layer.
RUN --mount=type=secret,id=packages --mount=type=cache,id=nuget-http,target=/nuget-http \
NUGET_HTTP_CACHE_PATH=/nuget-http PACKAGES_TOKEN="$(cat /run/secrets/packages)" dotnet restore src/Host/App.DbMigrator/App.DbMigrator.csproj
COPY src/ src/
RUN dotnet publish src/Host/App.DbMigrator/App.DbMigrator.csproj --configuration Release --no-restore --output /app

FROM mcr.microsoft.com/dotnet/aspnet:11.0.1-resolute-chiseled@sha256:c0ae9f8e4c8d69cee1d66dbed6b0fcc9fbbe460ac20315ea4abd1fc11fc8adf6
WORKDIR /app
COPY --from=build /app .
USER $APP_UID
ENV DOTNET_ENVIRONMENT=Production
ENTRYPOINT ["dotnet", "App.DbMigrator.dll"]
CMD ["apply", "--seed"]
