'use strict';
'require view';

return view.extend({
	load: function () { return Promise.resolve(); },
	render: function () {
		var tabs = [
			{ key: 'dashboard', title: 'Dashboard' },
			{ key: 'query-log', title: 'Query Log' },
			{ key: 'upstream-servers', title: 'Upstream Servers' },
			{ key: 'clients', title: 'Clients' },
			{ key: 'log', title: 'Log' },
			{ key: 'term', title: 'Terminal' },
			{ key: 'settings', title: 'Settings' }
		];
		var segment = window.location.pathname.split('/').filter(Boolean).pop();
		var tab = tabs.some(function (item) { return item.key === segment; }) ? segment : 'dashboard';
		var scriptname = L.env.scriptname || '/cgi-bin/luci';
		var tabmenu = document.getElementById('tabmenu');
		if (tabmenu) {
			var list = E('ul', { class: 'tabs', role: 'list' }, tabs.map(function (item) {
				return E('li', { class: 'tabmenu-item-' + item.key + (item.key === tab ? ' active' : '') }, [
					E('a', {
						href: scriptname + '/admin/services/digitalwrt-dns/' + item.key,
						'aria-current': item.key === tab ? 'page' : null
					}, item.title)
				]);
			}));
			var previous = E('button', { type: 'button', class: 'dw-tab-arrow', 'aria-label': 'Previous tab' }, '‹');
			var next = E('button', { type: 'button', class: 'dw-tab-arrow', 'aria-label': 'Next tab' }, '›');
			previous.addEventListener('click', function () { list.scrollBy({ left: -Math.round(list.clientWidth * .75), behavior: 'smooth' }); });
			next.addEventListener('click', function () { list.scrollBy({ left: Math.round(list.clientWidth * .75), behavior: 'smooth' }); });
			tabmenu.replaceChildren(previous, list, next);
			tabmenu.classList.add('dw-luci-nav');
			tabmenu.style.display = '';
			window.setTimeout(function () {
				var active = list.querySelector('[aria-current="page"]');
				if (active) active.scrollIntoView({ block: 'nearest', inline: 'center' });
			}, 0);
		}
		var frame = E('iframe', {
			id: 'digitalwrt-shell-frame',
			// The HTML route is stable while Next.js assets are content hashed.
			// Bump this with each deployed UI build so the iframe cannot reuse stale HTML.
			src: '/digitalwrt-dns-ui/engine/' + (tab === 'dashboard' ? '' : tab + '/') + '?v=1.2.0-rc21-protocols',
			title: 'DigitalWRT DNS',
			referrerpolicy: 'same-origin'
		});
		var root = E('main', { id: 'digitalwrt-shell' }, [
			E('link', { rel: 'stylesheet', href: '/luci-static/resources/view/digitalwrt/digitalwrt-shell.css' }),
			frame
		]);
		function sendToken() {
			if (frame.contentWindow && L.env.token)
				frame.contentWindow.postMessage({ kind: 'digitalwrt-token', token: L.env.token }, window.location.origin);
		}
		function sendAppearance() {
			if (!frame.contentWindow) return;
			var background = getComputedStyle(document.body).backgroundColor;
			var channels = background.match(/[\d.]+/g) || [];
			var brightness = channels.length >= 3 && !(background.startsWith('rgba') && Number(channels[3]) === 0) ? Number(channels[0]) * .2126 + Number(channels[1]) * .7152 + Number(channels[2]) * .0722 : 255;
			frame.contentWindow.postMessage({ kind: 'digitalwrt-appearance', mode: brightness < 128 ? 'dark' : 'light' }, window.location.origin);
		}
		function onMessage(event) {
			if (event.origin !== window.location.origin || event.source !== frame.contentWindow || !event.data) return;
			if (event.data.kind === 'digitalwrt-ready') {
				sendToken();
				sendAppearance();
			} else if (event.data.kind === 'digitalwrt-height') {
				var height = Number(event.data.height);
				if (Number.isFinite(height) && height >= 260 && height <= 20000 && Math.abs(frame.offsetHeight - height) > 4)
					frame.style.height = Math.ceil(height) + 'px';
			}
		}
		frame.addEventListener('load', function () { sendToken(); sendAppearance(); });
		window.addEventListener('message', onMessage);
		new MutationObserver(sendAppearance).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
		var appearance = document.getElementById('cb-appearance');
		if (appearance) appearance.addEventListener('click', function () { window.setTimeout(sendAppearance, 120); });
		if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sendAppearance);
		return root;
	}
});
