export const HERE_PATH = "/__rove/here"
export const OPEN_PATH = "/__rove/open"

export const PREVIEW_PASS_SCRIPT = `var here=function(){return fetch("${HERE_PATH}?"+Math.random(),{cache:"no-store"}).then(function(r){return r.status},function(){return 0})};
var redeem=function(ticket){return fetch("${OPEN_PATH}",{method:"POST",body:ticket}).catch(function(){})};
var dropWorkers=function(){return Promise.race([
  Promise.resolve().then(function(){return navigator.serviceWorker.getRegistrations()}).then(function(all){return Promise.all(all.map(function(one){return one.unregister()}))}),
  new Promise(function(done){setTimeout(done,2000)})
]).catch(function(){})};
`

export const reopenScript = (ticket: string): string =>
  `(function(){${PREVIEW_PASS_SCRIPT}here().then(function(status){return status===401?dropWorkers().then(function(){location.reload()}):redeem(${JSON.stringify(ticket)})})})()`
