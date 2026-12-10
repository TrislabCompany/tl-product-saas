# The dashboard image: the dashboard's build, served by the web app (src/Host/App.Web), which is also its
# backend-for-frontend (BFF, D-46). Stage 1 builds dist/ with npm. Stage 2 publishes the web app with the .NET SDK.
# Stage 3 is the chiseled ASP.NET runtime: no shell, no package manager, a non-root user, on port 8080, with the build
# in wwwroot, Bff__App=dashboard and its own prefix in the cache. The base images are pinned by digest; Renovate bumps them from roadmap phase 12
# on. The build context is the repository root (platform.yaml). The framework's npm and NuGet packages come from
# GitHub Packages, which asks for a token: the build gets it as the BuildKit secret `packages`
# (docker build --secret id=packages,env=PACKAGES_TOKEN), and no layer keeps it.

FROM node:24.22.3-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS front-end
WORKDIR /app
COPY clients/dashboard/package.json clients/dashboard/package-lock.json clients/dashboard/.npmrc ./
RUN --mount=type=secret,id=packages --mount=type=cache,id=npm,target=/root/.npm \
PACKAGES_TOKEN="$(cat /run/secrets/packages)" npm ci
COPY clients/dashboard/ ./
RUN npm run build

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
# The NuGet download cache is a BuildKit cache mount: it outlives the layers, so a changed project file
# downloads only the packages that changed. The packages themselves stay in the layer.
RUN --mount=type=secret,id=packages --mount=type=cache,id=nuget-http,target=/nuget-http \
NUGET_HTTP_CACHE_PATH=/nuget-http PACKAGES_TOKEN="$(cat /run/secrets/packages)" dotnet restore src/Host/App.Web/App.Web.csproj
COPY src/ src/
RUN dotnet publish src/Host/App.Web/App.Web.csproj --configuration Release --no-restore --output /app

FROM mcr.microsoft.com/dotnet/aspnet:11.0.1-resolute-chiseled@sha256:c0ae9f8e4c8d69cee1d66dbed6b0fcc9fbbe460ac20315ea4abd1fc11fc8adf6
WORKDIR /app
COPY --from=build /app .
COPY --from=front-end /app/dist wwwroot/
ENV Bff__App=dashboard \
    CachingOptions__KeyPrefix=dashboard
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "App.Web.dll"]
