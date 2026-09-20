% =========================================================================
% 单轴电机 MPC 控制器 1:1 C代码验证仿真 (MIL)
% =========================================================================
clear; clc; close all;

%% 1. 物理参数与 MPC 配置 (对应 MPC_Init 参数)
Np =15;            % 预测步长 (Prediction Horizon)
Nc = 5;            % 控制步长 (Control Horizon)
J_model = 0.051;     % 算法预设转动惯量 (kg*m^2)
b_model = 0.05;     % 算法预设摩擦系数
dt = 0.001;          % 采样时间 (10ms)
u_max = 6.8;        % 最大扭矩 (N*m)
u_min = -6.8;       % 最小扭矩 (N*m)

Q_pos = 150.0;      % 角度误差权重
Q_vel = 0.5;        % 速度误差权重 (目前为0，纯位置控制)
R_weight =1;     % 控制能量惩罚权重

%% 2. 初始化离散状态空间矩阵 (A, B)
A = [1, dt; 
     0, 1 - (b_model * dt) / J_model];
B = [0; 
     dt / J_model];

%% 3. 构建全局权重矩阵 (Q_bar, R_bar)
Q_bar = zeros(2*Np, 2*Np);
for i = 1:Np
    Q_bar(2*i-1, 2*i-1) = Q_pos;  % 奇数行/列为位置
    Q_bar(2*i, 2*i)     = Q_vel;  % 偶数行/列为速度
end
R_bar = R_weight * eye(Nc);

%% 4. 构建大矩阵 M (自由响应矩阵 F)
M = zeros(2*Np, 2);
Ak = A;
for k = 1:Np
    M(2*k-1 : 2*k, :) = Ak;
    Ak = Ak * A; % 递推 A^k
end

%% 5. 构建大矩阵 C (强迫响应矩阵 Phi，带末端控制量折叠！)
C = zeros(2*Np, Nc);
% 预计算 A^k * B
AkB = zeros(2*Np, 1);
AkB(1:2) = B;
for k = 2:Np
    AkB(2*k-1 : 2*k) = M(2*(k-1)-1 : 2*(k-1), :) * B;
end

% 拼装 C 矩阵
for i = 1:Np
    for j = 1:Nc
        if i >= j
            if j < Nc
                C(2*i-1 : 2*i, j) = AkB(2*(i-j)+1 : 2*(i-j)+2);
            else
                % 核心灵魂：Nc 步之后的控制量折叠相加
                sum_AkB = zeros(2,1);
                for m = 1 : (i - Nc + 1)
                    sum_AkB = sum_AkB + AkB(2*m-1 : 2*m);
                end
                C(2*i-1 : 2*i, j) = sum_AkB;
            end
        end
    end
end

%% 6. 计算 QP 求解器常数矩阵 H 和 E
E = 2 * C' * Q_bar;
H = E * C + 2 * R_bar;

fprintf('✅ MPC 矩阵初始化完成！H 矩阵维度: %dx%d\n', size(H,1), size(H,2));


%% =========================================================================
% 7. 闭环仿真环节 (对应 10ms 定时器中断)
% =========================================================================
T_sim = 2.0;                     % 总仿真时间 2 秒
N_sim = round(T_sim / dt);       % 仿真总步数

% 真实的物理电机参数 (用于模拟模型失配！您可以尝试把 J_real 改大)
J_real = 0.051; 
b_real = 0.05;
A_real = [1, dt; 0, 1 - (b_real * dt) / J_real];
B_real = [0; dt / J_real];

% 数据记录数组
X_log = zeros(2, N_sim); 
U_log = zeros(1, N_sim);
Ref_log = zeros(1, N_sim);

% 初始状态与目标
x_k = [0; 0];       % 当前 [位置; 速度]
Ref_P = 10.0;       % 目标位置 10 rad
Ref_V = 0.0;        % 目标速度 0 rad/s
U_opt = zeros(Nc, 1); % 求解器控制序列 (初始化为0)

QP_MAX_ITER = 50;   % PGS 最大迭代次数

for k = 1:N_sim
    % --- 第一步：计算自由响应与误差 ---
    X_free = M * x_k;
    
    X_ref_full = zeros(2*Np, 1);
    for i = 1:Np
        X_ref_full(2*i-1) = Ref_P;
        X_ref_full(2*i)   = Ref_V;
    end
    X_err = X_free - X_ref_full;
    
    % --- 第二步：计算梯度向量 g ---
    g = E * X_err;
    
    % --- 第三步：热启动 (移位) ---
    U_opt(1:end-1) = U_opt(2:end);
    % U_opt(end) 保持不变
    
    % --- 第四步：内嵌轻量级 QP 求解器 (Projected Gauss-Seidel) ---
    for iter = 1:QP_MAX_ITER
        for i = 1:Nc
            % 计算 H 矩阵第 i 行与 U 的点乘，但不包含对角线元素
            dot_result = H(i, :) * U_opt;
            h_ii = H(i, i);
            sum_val = dot_result - (h_ii * U_opt(i));
            
            % 无约束更新
            u_unconstrained = (-g(i) - sum_val) / h_ii;
            
            % 物理极限剪裁 (ABS 防抱死)
            if u_unconstrained > u_max
                U_opt(i) = u_max;
            elseif u_unconstrained < u_min
                U_opt(i) = u_min;
            else
                U_opt(i) = u_unconstrained;
            end
        end
    end
    
    % --- 第五步：滚动输出 ---
    u_out = U_opt(1);
    
    % --- 记录数据 ---
    X_log(:, k) = x_k;
    U_log(k) = u_out;
    Ref_log(k) = Ref_P;
    
    % --- 第六步：物理引擎更新 (实际电机响应) ---
    % 将算出的扭矩作用于真实的电机模型
    x_k = A_real * x_k + B_real * u_out;
end

%% =========================================================================
% 8. 绘制绝美波形图
% =========================================================================
t = (0:N_sim-1) * dt;

figure('Name', 'MPC 闭环阶跃响应仿真', 'Color', 'w', 'Position', [100, 100, 800, 600]);

% 子图 1: 位置追踪
subplot(2,1,1);
plot(t, Ref_log, 'r--', 'LineWidth', 2); hold on;
plot(t, X_log(1,:), 'b-', 'LineWidth', 2);
grid on;
title(['MPC 角度追踪 (Q=', num2str(Q_pos), ', R=', num2str(R_weight), ', Np=', num2str(Np), ')'], 'FontSize', 14);
ylabel('角度 Position (rad)', 'FontSize', 12);
legend('目标参考', '实际响应', 'Location', 'SouthEast');

% 子图 2: 控制力矩输出
subplot(2,1,2);
plot(t, U_log, 'm-', 'LineWidth', 1.5); hold on;
yline(u_max, 'r:', 'Max Torque', 'LineWidth', 1.5);
yline(u_min, 'r:', 'Min Torque', 'LineWidth', 1.5);
grid on;
title('控制力矩输出 (Control Torque U)', 'FontSize', 14);
xlabel('时间 Time (s)', 'FontSize', 12);
ylabel('力矩 Torque (N.m)', 'FontSize', 12);
ylim([u_min-1, u_max+1]);

% 计算超调量
peak_val = max(X_log(1,:));
if peak_val > Ref_P
    overshoot = (peak_val - Ref_P) / Ref_P * 100;
    fprintf('⚠️ 发生超调，最大超调量: %.2f%%\n', overshoot);
else
    fprintf('🌟 完美追踪，无超调！\n');
end