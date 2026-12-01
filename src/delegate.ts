
import {OfflineController} from './run.ts';
// This entry point makes the ordinary route structurally independent of DCO construction.
export function routeOffline(needsDelegation, createController, request) {
  if(needsDelegation!==true)return {route:'direct',controllerCreated:false,providerCalls:0};
  const controller=createController();
  return {route:'delegate',controller,result:controller.submit(request)};
}
export {OfflineController};
