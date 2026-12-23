var hash = location.hash;
location.replace(['#analysis', '#settings'].includes(hash) ? '/analysis.html' + hash : '/' + hash);
