const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const babel = require("@babel/core");
const presetEnv = require("@babel/preset-env");
const presetReact = require("@babel/preset-react");
const { test } = require("node:test");

const sourceRoot = path.resolve(
	process.env.SHC_TEST_SOURCE_ROOT || path.join(__dirname, ".."),
);

function compile(sourcePath, { require: localRequire, globals = {} }) {
	const source = fs.readFileSync(sourcePath, "utf8");
	const { code } = babel.transformSync(source, {
		configFile: false,
		babelrc: false,
		presets: [
			[presetEnv, { targets: { node: "current" } }],
			[presetReact, { pragma: "BdApi.React.createElement" }],
		],
	});
	const module = { exports: {} };
	const execute = new Function(
		"require",
		"module",
		"exports",
		...Object.keys(globals),
		code,
	);
	execute(localRequire, module, module.exports, ...Object.values(globals));
	return module.exports;
}

// CSS exports captured from Discord Stable web build 667580 on 2026-11-09.
// Keep the mangled keys and complete class values to exercise real discovery.
const namedChatCssModule = {
	chat: "chat_z_gUBg",
	chatContent: "chatContent_z_gUBg",
};

const chatCssModule = {
	TE: "chat_z_gUBg",
	q2: "chatContent_z_gUBg",
};

const containerCssModule = {
	kL: "container_H5ozaj",
	r0: "hubContainer_H5ozaj",
};

const iconCssModule = {
	Xs: "iconItem_Wx6SnQ iconBase_Wx6SnQ",
	gE: "actionIcon_Wx6SnQ",
};

const unrelatedBadgeCssModule = {
	zr: "verified_tbg0LG background_tbg0LG",
	PF: "staff_tbg0LG background_tbg0LG",
	_I: "partnered_tbg0LG background_tbg0LG",
	e4: "hub_tbg0LG hubContainer_tbg0LG background_tbg0LG",
	Kk: "icon_tbg0LG",
	Il: "verifiedHub_tbg0LG hubContainer_tbg0LG background_tbg0LG",
};

function createEnvironment({
	renderer = () => ({ render() {} }),
	cssModules = [
		chatCssModule,
		unrelatedBadgeCssModule,
		containerCssModule,
		iconCssModule,
	],
} = {}) {
	const logs = [];
	const console = Object.fromEntries(
		["log", "warn", "error"].map((method) => [
			method,
			(...args) => logs.push({ method, args }),
		]),
	);
	let containerAvailable = true;
	const dispatcher = {
		_actionHandlers: {
			_nodes: new Map([
				["permission-token", { actionHandler() {} }],
				["channel-token", { actionHandler() {} }],
			]),
		},
	};
	const stores = Object.fromEntries(
		[
			"UserStore",
			"ChannelStore",
			"GuildStore",
			"GuildRoleStore",
			"GuildChannelStore",
			"PermissionStore",
			"ChannelListStore",
			"ReadStateStore",
		].map((name) => [
			name,
			{
				_dispatchToken: `${name === "PermissionStore" ? "permission" : "channel"}-token`,
				_dispatcher: dispatcher,
			},
		]),
	);
	const byKeys = {
		"getUserAvatarURL,getGuildIconURL": {
			getUserAvatarURL() {},
			getGuildIconURL() {},
		},
		getMember: { getMember() {}, isMember() {} },
		setLocale: { setLocale() {} },
		getChannelPermissions: { can() {} },
		"dispatch,subscribe": dispatcher,
		createChannelRecord: {
			createChannelRecord(value) {
				return value;
			},
		},
		DEFAULT_AVATARS: {
			DEFAULT_AVATARS: ["https://example.invalid/avatar.png"],
		},
		getVoiceStateStats: { getChannelId() {} },
		handleUserContextMenu: { react() {} },
		"isCollapsed,getCollapsedCategories": { isCollapsed() {} },
	};
	const webpack = {
		Filters: { byStrings: (...needles) => ({ needles }) },
		getModule: (filter) => {
			const candidates = [
				{ ADD_REACTIONS: 1 },
				{ GUILD_VOICE: 2 },
				...cssModules.filter(
					(module) => module !== containerCssModule || containerAvailable,
				),
			];
			return candidates.find(filter);
		},
		getByKeys: (...keys) => {
			const value = byKeys[keys.join(",")];
			return typeof value === "function" ? value() : value;
		},
		getStore: (name) => stores[name],
		getMangled: (name) => {
			switch (name) {
				case "transitionTo - Transitioning to ":
					return { transitionTo() {} };
				case 'location:"channel_item"':
					return renderer();
				case "overflow-more-roles-":
					return { RolePill() {} };
				case "setFlag: user cannot be undefined":
					return { fetchProfile() {} };
				case ".computeLurkerPermissionsAllowList()":
					return { can() {} };
				default:
					return {};
			}
		},
		getBySource: () => ({ route: true }),
	};
	const BdApi = {
		Webpack: webpack,
		React: { createElement() {}, memo() {}, useState() {}, useEffect() {} },
		ReactDOM: { render() {} },
		ReactUtils: { getInternalInstance() {}, getOwnerInstance() {} },
		DOM: { addStyle() {}, removeStyle() {} },
		ContextMenu: { patch() {}, unpatch() {}, buildItem() {} },
		Utils: { findInTree() {} },
		Components: { Tooltip() {}, Text() {} },
	};
	const dispatcherPath = path.join(sourceRoot, "src/utils/dispatcher.js");
	const dispatcherExports = compile(dispatcherPath, {
		require: require.bind(module),
	});
	const modulesPath = path.join(sourceRoot, "src/utils/modules.js");
	const moduleExports = compile(modulesPath, {
		require: (specifier) => {
			if (specifier === "./dispatcher") return dispatcherExports;
			throw new Error(`Unexpected modules.js dependency: ${specifier}`);
		},
		globals: { BdApi, console },
	});
	return {
		BdApi,
		logs,
		moduleExports,
		setContainerAvailable(value) {
			containerAvailable = value;
		},
		setRenderer(value) {
			renderer = () => value;
		},
	};
}

function loadPlugin(
	environment,
	{
		now = () => 0,
		timers = {},
		stubDoStart = true,
		version = "test",
		repository = "JustOptimize/ShowHiddenChannels",
	} = {},
) {
	const NativeDate = Date;
	class TestDate extends NativeDate {
		static now() {
			return now();
		}
	}
	const pluginPath = path.join(sourceRoot, "src/index.js");
	const pluginExports = compile(pluginPath, {
		require: (specifier) => {
			if (specifier === "./styles.css") return {};
			if (specifier === "./utils/channelIcons")
				return { installLockedChannelIcons() {} };
			if (specifier === "./utils/modules") return environment.moduleExports;
			throw new Error(`Unexpected index.js dependency: ${specifier}`);
		},
		globals: {
			BdApi: class {
				static Webpack = environment.BdApi.Webpack;

				constructor() {
					this.Data = { load: () => ({ checkForUpdates: false }) };
					this.UI = {
						showConfirmationModal: (...args) => {
							if (!environment.modals) environment.modals = [];
							environment.modals.push(args);
						},
					};
					this.Plugins = { disable() {} };
				}
			},
			console: {
				...console,
				warn: (...args) => environment.logs.push({ method: "warn", args }),
			},
			Date: TestDate,
			setInterval: timers.setInterval ?? global.setInterval,
			clearInterval: timers.clearInterval ?? global.clearInterval,
			__VERSION__: version,
			__GITHUB_REPOSITORY__: repository,
			__CHANGELOG__: [],
		},
	});
	const Plugin = pluginExports.default;
	const plugin = new Plugin({ name: "ShowHiddenChannels", version: "test" });
	if (stubDoStart) {
		plugin.doStart = () => {
			environment.didStart = true;
		};
	}
	return plugin;
}

test("update checks use the public asset only after a confirmed fork rate limit", async (t) => {
	const repository = "example/ShowHiddenChannels";
	const releasesUrl = `https://github.com/${repository}/releases`;
	const releaseApi = `https://api.github.com/repos/${repository}/releases/tags/Nightly-Fork`;
	const latestUrl = `${releasesUrl}/latest`;
	const stableTagUrl = `${releasesUrl}/tag/Nightly-Fork`;
	const assetUrl = `${releasesUrl}/download/Nightly-Fork/ShowHiddenChannels.plugin.js`;
	const rateLimited = {
		status: 403,
		headers: new Headers({ "x-ratelimit-remaining": "0" }),
	};
	const release = {
		draft: false,
		prerelease: false,
		tag_name: "Nightly-Fork",
		assets: [
			{ name: "ShowHiddenChannels.plugin.js", browser_download_url: assetUrl },
		],
	};
	const cases = [
		["standard API success", Response.json(release), null, [assetUrl], true],
		["quota exhausted", rateLimited, stableTagUrl, [latestUrl, assetUrl], true],
		[
			"different stable release",
			rateLimited,
			`${releasesUrl}/tag/v7`,
			[latestUrl],
			false,
		],
		["ordinary HTTP 403", new Response(null, { status: 403 }), null, [], false],
	];
	for (const [
		name,
		apiResponse,
		finalUrl,
		followingUrls,
		shouldOfferUpdate,
	] of cases) {
		await t.test(name, async () => {
			const environment = createEnvironment();
			const plugin = loadPlugin(environment, { repository, version: "6.16" });
			const requests = [];
			const errors = [];
			plugin.api.UI.showToast = (message) => errors.push(message);
			plugin.api.Net = {
				async fetch(url, options) {
					requests.push([url, options.method ?? "GET"]);
					if (url === releaseApi) return apiResponse;
					if (url === latestUrl) return { ok: true, url: finalUrl };
					if (url === assetUrl) {
						return new Response(
							"/**\n * @name ShowHiddenChannels\n * @version 6.17\n */",
						);
					}
					throw new Error(`Unexpected update URL: ${url}`);
				},
			};
			await plugin.checkForUpdates();
			assert.deepEqual(
				requests,
				[releaseApi, ...followingUrls].map((url) => [
					url,
					url === latestUrl ? "HEAD" : "GET",
				]),
			);
			if (shouldOfferUpdate) {
				assert.equal(errors.length, 0);
				assert.match(environment.modals?.[0]?.[1], /v6\.17 - Nightly-Fork/);
			} else {
				assert.equal(errors.length, 1);
				assert.equal(environment.modals, undefined);
			}
		});
	}
});

test("module validation accepts a renderer with a render function", () => {
	const environment = createEnvironment();
	const modules = environment.moduleExports.getModules();

	assert.equal(typeof modules.ChannelItemRenderer.render, "function");
	assert.equal(environment.moduleExports.loaded_successfully, true);
	assert.ok(
		environment.logs.some(({ args }) => args.includes("All variables found.")),
	);
});

test("getClasses supports legacy named CSS keys", () => {
	const environment = createEnvironment({ cssModules: [namedChatCssModule] });

	assert.deepEqual(
		environment.moduleExports.getClasses("chat", "chatContent"),
		{
			chat: "chat_z_gUBg",
			chatContent: "chatContent_z_gUBg",
		},
	);
});

test("getClasses finds captured mangled CSS keys and preserves composed values", () => {
	const environment = createEnvironment({ cssModules: [iconCssModule] });

	assert.deepEqual(
		environment.moduleExports.getClasses("iconItem", "actionIcon"),
		{
			iconItem: "iconItem_Wx6SnQ iconBase_Wx6SnQ",
			actionIcon: "actionIcon_Wx6SnQ",
		},
	);
});

test("getClasses skips unrelated CSS and selects the exact container class pair", () => {
	const unrelatedEnvironment = createEnvironment({
		cssModules: [unrelatedBadgeCssModule],
	});
	assert.deepEqual(
		unrelatedEnvironment.moduleExports.getClasses("container", "hubContainer"),
		{ container: undefined, hubContainer: undefined },
	);

	const environment = createEnvironment({
		cssModules: [unrelatedBadgeCssModule, containerCssModule],
	});

	assert.deepEqual(
		environment.moduleExports.getClasses("container", "hubContainer"),
		{
			container: "container_H5ozaj",
			hubContainer: "hubContainer_H5ozaj",
		},
	);
});

test("module loading exposes all three captured CSS module results", () => {
	const environment = createEnvironment();
	const modules = environment.moduleExports.getModules();

	assert.deepEqual(
		{
			chat: modules.chat,
			container: modules.container,
			iconItem: modules.iconItem,
			actionIcon: modules.actionIcon,
		},
		{
			chat: "chat_z_gUBg",
			container: "container_H5ozaj",
			iconItem: "iconItem_Wx6SnQ iconBase_Wx6SnQ",
			actionIcon: "actionIcon_Wx6SnQ",
		},
	);
});

test("getClasses does not combine requested classes from separate modules", () => {
	const environment = createEnvironment({
		cssModules: [
			{ chat: "chat_z_gUBg" },
			{ chatContent: "chatContent_z_gUBg" },
		],
	});

	assert.deepEqual(
		environment.moduleExports.getClasses("chat", "chatContent"),
		{
			chat: undefined,
			chatContent: undefined,
		},
	);
});

test("missing CSS classes return undefined and fail module validation", () => {
	const environment = createEnvironment({
		cssModules: [containerCssModule, iconCssModule],
	});

	assert.deepEqual(
		environment.moduleExports.getClasses("chat", "chatContent"),
		{
			chat: undefined,
			chatContent: undefined,
		},
	);
	environment.moduleExports.getModules();
	assert.equal(environment.moduleExports.loaded_successfully, false);
	assert.ok(
		environment.logs.some(({ args }) =>
			args.includes("Variable not found: chat"),
		),
	);
});

for (const [description, renderer] of [
	["missing renderer export", {}],
	["undefined renderer method", { render: undefined }],
	["non-function renderer method", { render: "not a function" }],
]) {
	test(`module validation rejects ${description}`, () => {
		const environment = createEnvironment({ renderer: () => renderer });
		environment.moduleExports.getModules();

		assert.equal(environment.moduleExports.loaded_successfully, false);
		assert.ok(
			environment.logs.some(({ args }) =>
				args.some(
					(value) =>
						typeof value === "string" && value.includes("ChannelItemRenderer"),
				),
			),
			"expected a ChannelItemRenderer validation error",
		);
	});
}

test("unloading modules allows a failed renderer lookup to recover", () => {
	const environment = createEnvironment({ renderer: () => ({}) });
	environment.moduleExports.getModules();
	assert.equal(environment.moduleExports.loaded_successfully, false);

	environment.setRenderer({ render() {} });
	environment.moduleExports.UnloadModules();
	environment.moduleExports.getModules();

	assert.equal(environment.moduleExports.loaded_successfully, true);
	assert.equal(
		typeof environment.moduleExports.getModules().ChannelItemRenderer.render,
		"function",
	);
});

test("startup timeout logs and reaches the broken-module gate", async () => {
	let timestamp = 0;
	let callback;
	let cleared = false;
	const environment = createEnvironment({ renderer: () => ({}) });
	environment.setContainerAvailable(false);
	const plugin = loadPlugin(environment, {
		now: () => timestamp,
		timers: {
			setInterval(fn) {
				callback = fn;
				return 7;
			},
			clearInterval(id) {
				assert.equal(id, 7);
				cleared = true;
			},
		},
	});
	let settled = false;
	const starting = plugin.start().finally(() => {
		settled = true;
	});
	await Promise.resolve();
	timestamp = 10000;
	assert.doesNotThrow(callback);
	await starting;

	assert.equal(cleared, true);
	assert.equal(settled, true);
	assert.ok(
		environment.logs.some(
			({ method, args }) =>
				method === "error" &&
				args.some(
					(value) =>
						typeof value === "string" &&
						value.includes("Timed out waiting for container"),
				),
		),
		"expected the timeout to be logged",
	);
	assert.ok(environment.modals?.[0]?.[0].includes("Broken Modules"));
});

test("startup proceeds when the container becomes ready", async () => {
	let callback;
	const environment = createEnvironment();
	environment.setContainerAvailable(false);
	const plugin = loadPlugin(environment, {
		timers: {
			setInterval(fn) {
				callback = fn;
				return 8;
			},
			clearInterval() {},
		},
	});
	const starting = plugin.start();
	await Promise.resolve();
	environment.setContainerAvailable(true);
	assert.doesNotThrow(callback);
	await starting;

	assert.equal(environment.didStart, true);
	assert.equal(
		environment.logs.some(({ args }) =>
			args.some(
				(value) =>
					typeof value === "string" &&
					value.includes("Timed out waiting for container"),
			),
		),
		false,
	);
});

test("doStart installs the normal UI without calling an experiment hook", () => {
	const environment = createEnvironment();
	const plugin = loadPlugin(environment, { stubDoStart: false });
	const events = [];
	plugin.api.Data.load = () => "test";
	environment.BdApi.DOM.addStyle = (name) => events.push(name);
	plugin.Patch = () => events.push("patch");
	plugin.rerenderChannels = () => events.push("rerender");
	plugin.applyPrivateChannelHidingExperimentHotfix = () =>
		assert.fail("Startup must not apply the retired override");

	plugin.doStart();
	assert.deepEqual(events, ["ShowHiddenChannels", "patch", "rerender"]);
});

const permissions = { VIEW_CHANNEL: 1024n, CONNECT: 1048576n };
const TextElement = { Colors: {}, Sizes: {} };
const React = {
	createElement: (type, props, ...children) => ({
		type,
		props,
		children: children.flat(Infinity),
	}),
	memo: (component) => component,
};

function renderNodes(node) {
	return [node, ...(node?.children ?? []).flatMap(renderNodes)];
}

test("the information screen keeps available metadata and omits redacted fields", () => {
	const guild = { id: "guild" };
	const modules = {
		DiscordConstants: { Permissions: permissions },
		Components: { TextElement },
		GuildStore: { getGuild: () => guild },
		GuildRoleStore: { getRolesSnapshot: () => ({}) },
		React,
	};
	const { Lockscreen } = compile(
		path.join(sourceRoot, "src/components/Lockscreen.jsx"),
		{
			require: (name) => {
				if (name === "../utils/modules") return { getModules: () => modules };
				if (name === "../utils/date")
					return {
						getDateFromSnowflake: (id) => `date:${id}`,
						convertToHMS: () => "five seconds",
					};
				return name;
			},
			globals: { BdApi: { React } },
		},
	);
	const channel = {
		id: "channel",
		guild_id: guild.id,
		type: 2,
		topic: "Topic from channel record",
		bitrate: 64000,
		lastMessageId: "message",
		rateLimitPerUser: 5,
		isSpoilerChannel: () => true,
		permissionOverwrites: {},
	};
	const settings = { showPerms: true, showAdmin: "channel" };
	const redacted = renderNodes(
		Lockscreen({ channel: { ...channel, isObfuscated: () => true }, settings }),
	);
	assert.ok(redacted.includes("date:channel"));
	assert.ok(redacted.includes("five seconds"));
	assert.ok(redacted.includes("Spoiler Channel 👁️"));
	assert.ok(
		!redacted.includes(channel.topic) && !redacted.includes("date:message"),
	);
	assert.ok(!redacted.includes(64));
	assert.ok(!redacted.some((node) => node?.type === "./ForumComponent"));
	assert.ok(!redacted.some((node) => node?.type === "./UserMentionsComponent"));
	assert.ok(!redacted.some((node) => node?.type === "./ChannelRolesComponent"));
	assert.equal(
		redacted.find((node) => node?.type === "./AdminRolesComponent").props
			.settings,
		settings,
	);

	const ordinary = renderNodes(
		Lockscreen({ channel, settings, isLockedVoiceChannel: true }),
	);
	assert.ok(
		ordinary.includes(channel.topic) && ordinary.includes("date:message"),
	);
	assert.ok(ordinary.includes(64));
	assert.equal(
		ordinary.find((node) => node?.type === "./UserMentionsComponent").props
			.permission,
		permissions.CONNECT,
	);
	assert.equal(
		ordinary.find((node) => node?.type === "./ChannelRolesComponent").props
			.permission,
		permissions.CONNECT,
	);
});

test("locked voice member entries require visibility and connect permission", () => {
	const [allowed, hidden, locked] = ["allowed", "hidden", "locked"];
	const presented = [];
	const users = new Map([allowed, hidden, locked].map((id) => [id, { id }]));
	const modules = {
		DiscordConstants: { Permissions: permissions },
		Components: { TextElement },
		React: {
			...React,
			useState: (initial) => [initial, () => {}],
			useEffect: (effect) => effect(),
		},
		UserStore: {
			getUser(id) {
				assert.notEqual(id, "role");
				return users.get(id);
			},
		},
		ProfileActions: { fetchProfile: () => assert.fail("All users are cached") },
		GuildMemberStore: { isMember: () => true },
		PermissionUtils: {
			can: ({ permission, user }) =>
				permission === permissions.VIEW_CHANNEL
					? user.id !== hidden
					: user.id !== locked,
		},
		UserMentions: { react: ({ userId }) => presented.push(userId) },
	};
	const { default: UserMentionsComponent } = compile(
		path.join(sourceRoot, "src/components/UserMentionsComponent.jsx"),
		{
			require: () => ({ getModules: () => modules }),
			globals: { BdApi: { React } },
		},
	);
	UserMentionsComponent({
		channel: {
			id: "voice",
			permissionOverwrites: {
				allowed: { id: allowed, type: 1 },
				hidden: { id: hidden, type: 1 },
				locked: { id: locked, type: 1 },
				role: { id: "role", type: 0 },
			},
		},
		guild: { id: "guild" },
		settings: { showPerms: true },
		permission: permissions.CONNECT,
	});
	assert.deepEqual(presented, [allowed]);
});
