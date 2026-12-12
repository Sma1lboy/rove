# Codex 0.177.1 internal events and exec fields

See [replay notes](codex-chat.md) for the wire format and persistence rules. External types are listed by name.

## EventMsg (Rust names before serde and persistence)

| Variant | Fields |
| --- | --- |
| `Error` | message, codex_error_info, misalignment |
| `Warning` | message |
| `AuthRecoveryStarted` | provider, message |
| `AuthRecoveryCompleted` | provider, message |
| `GuardianWarning` | message |
| `RealtimeConversationStarted` | realtime_session_id, version |
| `RealtimeConversationRealtime` | payload |
| `RealtimeConversationClosed` | reason |
| `RealtimeConversationSdp` | sdp |
| `ModelReroute` | from_model, to_model, reason |
| `ModelVerification` | verifications |
| `TurnModerationMetadata` | metadata |
| `SafetyBuffering` | model, use_cases, reasons, show_buffering_ui, faster_model |
| `ContextCompacted` | ContextCompactedEvent |
| `ThreadRolledBack` | num_turns |
| `TurnStarted` | turn_attribution, turn_id, client_turn_id, root_turn_id, trace_id, started_at, model_context_window, collaboration_mode_kind |
| `ThreadSettingsApplied` | thread_id, thread_settings |
| `TurnComplete` | root_turn_id, turn_id, client_turn_id, last_agent_message, error, started_at, completed_at, duration_ms, time_to_first_token_ms |
| `TokenCount` | info, rate_limits |
| `AgentMessage` | moderation, message, phase, memory_citation, delivery, questions |
| `UserMessage` | client_id, message, images, image_details, file_ids, file_id_details, image_order, local_images, local_image_details, audio, audio_references, audio_order, local_audio, text_elements |
| `AgentReasoning` | text |
| `AgentReasoningRawContent` | text |
| `AgentReasoningSectionBreak` | item_id, summary_index |
| `SessionConfigured` | session_id, thread_id, forked_from_id, parent_thread_id, thread_source, thread_name, model, model_provider_id, service_tier, approval_policy, approvals_reviewer, permission_profile, active_permission_profile, cwd, reasoning_effort, network_proxy, rollout_path |
| `EnvironmentConnected` | environment_id |
| `EnvironmentDisconnected` | environment_id |
| `ThreadGoalUpdated` | thread_id, turn_id, goal |
| `ThreadQueueChanged` | thread_id |
| `McpStartupUpdate` | server, environment_id, status, duration_ms |
| `McpStartupComplete` | ready, failed, cancelled |
| `McpToolCallBegin` | call_id, turn_id, invocation, connector_id, mcp_app_resource_uri, mcp_app_ui, link_id, app_name, action_name, plugin_id, read_only_hint |
| `McpToolCallEnd` | call_id, turn_id, invocation, connector_id, mcp_app_resource_uri, mcp_app_ui, link_id, app_name, action_name, plugin_id, read_only_hint, duration, result |
| `WebSearchBegin` | call_id |
| `WebSearchEnd` | call_id, query, action, results |
| `ImageGenerationBegin` | call_id |
| `ImageGenerationEnd` | call_id, status, revised_prompt, image, transparent_background, failure, saved_path, input_images, generation_id, image_metadata |
| `ExecCommandBegin` | call_id, plugin_id, script_path, process_id, turn_id, started_at_ms, command, cwd, parsed_cmd, source, interaction_input |
| `ExecCommandOutputDelta` | call_id, stream, chunk |
| `TerminalInteraction` | call_id, process_id, stdin |
| `ExecCommandEnd` | call_id, plugin_id, script_path, process_id, turn_id, completed_at_ms, command, cwd, parsed_cmd, source, interaction_input, aggregated_output, exit_code, duration, status |
| `ViewImageToolCall` | call_id, path |
| `ExecApprovalRequest` | model_context, kind, call_id, plugin_id, script_path, approval_id, turn_id, environment_id, started_at_ms, command, cwd, reason, network_approval_context, proposed_execpolicy_amendment, proposed_network_policy_amendments, additional_permissions, available_decisions, parsed_cmd |
| `NetworkApprovalResolved` | — |
| `PermissionReplyError` | — |
| `RequestPermissions` | reply_id, call_id, turn_id, environment_id, started_at_ms, reason, permissions, cwd |
| `RequestUserInput` | reply_id, call_id, turn_id, questions, is_blocking, auto_resolution_ms |
| `DynamicToolCallRequest` | call_id, turn_id, started_at_ms, namespace, tool, arguments |
| `DynamicToolCallResponse` | call_id, turn_id, completed_at_ms, namespace, tool, arguments, content_items, success, error, duration |
| `ElicitationRequest` | turn_id, server_name, environment_id, id, request |
| `ElicitationAbandoned` | server_name, id |
| `ApplyPatchApprovalRequest` | call_id, turn_id, started_at_ms, changes, reason, grant_root |
| `GuardianAssessment` | review_reason, model_context, id, target_item_id, plugin_id, script_path, turn_id, started_at_ms, completed_at_ms, status, risk_level, user_authorization, rationale, decision_source, action |
| `DeprecationNotice` | summary, details |
| `StreamError` | message, codex_error_info, additional_details |
| `PatchApplyBegin` | call_id, turn_id, auto_approved, changes |
| `PatchApplyUpdated` | call_id, changes |
| `PatchApplyEnd` | call_id, turn_id, stdout, stderr, success, changes, status |
| `TurnDiff` | unified_diff |
| `RealtimeConversationListVoicesResponse` | voices |
| `PlanUpdate` | explanation, plan |
| `TurnAborted` | root_turn_id, turn_id, client_turn_id, reason, error, started_at, completed_at, duration_ms |
| `ShutdownComplete` | — |
| `EnteredReviewMode` | target, user_facing_hint, turn_id, item_id |
| `ExitedReviewMode` | turn_id, item_id, review_output |
| `RawResponseItem` | item |
| `RawResponseCompleted` | response_id, guardian, token_usage, usage_metadata |
| `PrivateSessionEvent` | thread_id, event |
| `ItemStarted` | thread_id, turn_id, item, started_at_ms |
| `ItemCompleted` | thread_id, turn_id, item, content_token_count, started_at_ms, completed_at_ms |
| `HookStarted` | turn_id, run |
| `HookCompleted` | turn_id, run |
| `AgentMessageContentDelta` | thread_id, turn_id, item_id, delta |
| `PlanDelta` | thread_id, turn_id, item_id, delta |
| `ReasoningContentDelta` | thread_id, turn_id, item_id, delta, summary_index |
| `ReasoningRawContentDelta` | thread_id, turn_id, item_id, delta, content_index |
| `CollabAgentSpawnBegin` | call_id, started_at_ms, sender_thread_id, prompt, model, reasoning_effort |
| `CollabAgentSpawnEnd` | call_id, completed_at_ms, sender_thread_id, new_thread_id, new_agent_nickname, new_agent_role, prompt, model, reasoning_effort, status |
| `CollabAgentInteractionBegin` | call_id, started_at_ms, sender_thread_id, receiver_thread_id, prompt |
| `CollabAgentInteractionEnd` | call_id, completed_at_ms, sender_thread_id, receiver_thread_id, receiver_agent_nickname, receiver_agent_role, prompt, status |
| `CollabWaitingBegin` | started_at_ms, sender_thread_id, receiver_thread_ids, receiver_agents, call_id |
| `CollabWaitingEnd` | sender_thread_id, call_id, completed_at_ms, agent_statuses, statuses |
| `CollabCloseBegin` | call_id, started_at_ms, sender_thread_id, receiver_thread_id |
| `CollabCloseEnd` | call_id, completed_at_ms, sender_thread_id, receiver_thread_id, receiver_agent_nickname, receiver_agent_role, status |
| `CollabResumeBegin` | call_id, started_at_ms, sender_thread_id, receiver_thread_id, receiver_agent_nickname, receiver_agent_role |
| `CollabResumeEnd` | call_id, completed_at_ms, sender_thread_id, receiver_thread_id, receiver_agent_nickname, receiver_agent_role, status |
| `SubAgentActivity` | model, reasoning_effort, event_id, occurred_at_ms, agent_thread_id, agent_path, kind |

## TurnItem (Rust names before serde and persistence)

| Variant | Fields |
| --- | --- |
| `UserMessage` | id, client_id, content |
| `FunctionCallOutput` | id, name, namespace, output |
| `HookPrompt` | id, fragments |
| `AgentMessage` | moderation, id, content, phase, memory_citation, delivery, questions |
| `Plan` | id, text |
| `Reasoning` | id, summary_text, raw_content |
| `CommandExecution` | sandbox_type, model_context, id, plugin_id, script_path, process_id, command, cwd, parsed_cmd, source, interaction_input, status, aggregated_output, exit_code, duration |
| `DynamicToolCall` | id, namespace, tool, arguments, status, content_items, success, error, duration |
| `CollabAgentToolCall` | id, tool, status, sender_thread_id, receiver_thread_ids, receiver_agents, prompt, model, reasoning_effort, agents_states |
| `SubAgentActivity` | model, reasoning_effort, id, kind, agent_thread_id, agent_path |
| `WebSearch` | id, query, action, results |
| `ImageView` | id, path |
| `Extension` | ExtensionItem |
| `ImageGeneration` | id, status, revised_prompt, result, saved_path |
| `EnteredReviewMode` | id, target, user_facing_hint |
| `ExitedReviewMode` | id, review_output |
| `FileChange` | id, changes, status, auto_approved, stdout, stderr |
| `McpToolCall` | id, server, environment_id, tool, arguments, connector_id, mcp_app_resource_uri, mcp_app_ui, link_id, app_name, action_name, plugin_id, read_only_hint, status, result, error, duration |
| `ContextCompaction` | id |

## exec JSON payloads

| Variant | Fields |
| --- | --- |
| `ThreadStartedEvent` | thread_id |
| `TurnStartedEvent` | — |
| `TurnCompletedEvent` | usage |
| `TurnFailedEvent` | error |
| `Usage` | input_tokens, cached_input_tokens, cache_write_input_tokens, output_tokens, reasoning_output_tokens |
| `ItemStartedEvent` | item |
| `ItemCompletedEvent` | item |
| `ItemUpdatedEvent` | item |
| `ThreadErrorEvent` | message |
| `ThreadItem` | id, details |
| `AgentMessageItem` | text, phase |
| `ReasoningItem` | text |
| `CommandExecutionItem` | command, aggregated_output, exit_code, status |
| `FileUpdateChange` | path, kind |
| `FileChangeItem` | changes, status |
| `CollabAgentState` | status, message |
| `CollabToolCallItem` | tool, sender_thread_id, receiver_thread_ids, prompt, agents_states, status |
| `McpToolCallItemResult` | content, meta, structured_content |
| `McpToolCallItemError` | message |
| `McpToolCallItem` | server, tool, arguments, result, error, status |
| `WebSearchItem` | call_id, query, action, results |
| `ErrorItem` | message |
| `TodoItem` | text, completed |
| `TodoListItem` | items |
