'use strict';
'require view';

return view.extend({
	load: function () { return Promise.resolve(); },
	render: function () {
		var frame = E('iframe', {
			id: 'digitalwrt-shell-frame',
			src: '/digitalwrt-dns-ui/engine/',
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
		function onMessage(event) {
			if (event.origin === window.location.origin && event.source === frame.contentWindow && event.data && event.data.kind === 'digitalwrt-ready')
				sendToken();
		}
		frame.addEventListener('load', sendToken);
		window.addEventListener('message', onMessage);
		return root;
	}
});
