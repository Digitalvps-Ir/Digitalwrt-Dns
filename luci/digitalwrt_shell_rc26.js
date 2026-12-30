'use strict';
'require view';

return view.extend({
	load: function () { return Promise.resolve(); },
	render: function () {
		var tabs = [
			{ key: 'dashboard', title: 'داشبورد' },
			{ key: 'management', title: 'مدیریت DNS', path: 'dashboard#dns-management' },
			{ key: 'query-log', title: 'درخواست‌ها' },
			{ key: 'upstream-servers', title: 'بالادستی‌ها' },
			{ key: 'clients', title: 'دستگاه‌ها' },
			{ key: 'log', title: 'لاگ' },
			{ key: 'term', title: 'ترمینال' }
		];
		var segment = window.location.pathname.split('/').filter(Boolean).pop();
		var tab = segment === 'settings' || tabs.some(function (item) { return !item.path && item.key === segment; }) ? segment : 'dashboard';
		var scriptname = L.env.scriptname || '/cgi-bin/luci';
		var tabmenu = document.getElementById('tabmenu');
		function managementSelected() {
			return tab === 'dashboard' && window.location.hash === '#dns-management';
		}
		function showManagement() {
			if (!managementSelected() || !frame.contentDocument) return;
			var target = frame.contentDocument.getElementById('dns-management');
			if (target) target.scrollIntoView({ block: 'start' });
		}
		function updateActive() {
			if (!tabmenu) return;
			var selected = managementSelected() ? 'management' : tab;
			tabmenu.querySelectorAll('[data-dw-tab]').forEach(function (link) {
				var active = link.dataset.dwTab === selected;
				link.parentElement.classList.toggle('active', active);
				if (active) link.setAttribute('aria-current', 'page');
				else link.removeAttribute('aria-current');
			});
		}
		if (tabmenu) {
			var list = E('ul', { class: 'tabs', role: 'list' }, tabs.map(function (item) {
				return E('li', { class: 'tabmenu-item-' + item.key }, [
					E('a', {
						href: scriptname + '/admin/services/digitalwrt-dns/' + (item.path || item.key),
						'data-dw-tab': item.key
					}, item.title)
				]);
			}));
			tabmenu.replaceChildren(list);
			tabmenu.classList.add('dw-luci-nav');
			tabmenu.style.display = '';
			updateActive();
			list.addEventListener('click', function (event) {
				if (event.target.closest('[data-dw-tab="management"]')) window.requestAnimationFrame(showManagement);
			});
			window.addEventListener('hashchange', function () { updateActive(); showManagement(); });
		}
		var frame = E('iframe', {
			id: 'digitalwrt-shell-frame',
			// The HTML route is stable while Next.js assets are content hashed.
			// Bump this with each deployed UI build so the iframe cannot reuse stale HTML.
			src: '/digitalwrt-dns-ui/engine/' + (tab === 'dashboard' ? '' : tab + '/') + '?v=1.2.0-rc26-dns-verify',
			title: 'DigitalWRT DNS',
			referrerpolicy: 'same-origin'
		});
		var root = E('main', { id: 'digitalwrt-shell' }, [
			E('link', { rel: 'stylesheet', href: '/luci-static/resources/view/digitalwrt/digitalwrt-shell.css?v=26' }),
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
		var initialManagementScroll = managementSelected();
		function onMessage(event) {
			if (event.origin !== window.location.origin || event.source !== frame.contentWindow || !event.data) return;
			if (event.data.kind === 'digitalwrt-ready') {
				sendToken();
				sendAppearance();
				showManagement();
			} else if (event.data.kind === 'digitalwrt-height') {
				var height = Number(event.data.height);
				if (Number.isFinite(height) && height >= 260 && height <= 20000 && Math.abs(frame.offsetHeight - height) > 4)
					frame.style.height = Math.ceil(height) + 'px';
				if (initialManagementScroll && height >= 260) {
					initialManagementScroll = false;
					showManagement();
				}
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
