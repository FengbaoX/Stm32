cmake_minimum_required(VERSION 3.22)

#
# This file is generated only once,
# and is not re-generated if converter is called multiple times.
#
# User is free to modify the file as much as necessary
#

# Setup compiler settings
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS ON)


# Define the build type
if(NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE "Debug")
endif()

# Set the project name
set(CMAKE_PROJECT_NAME H7_test)

# Enable compile command to ease indexing with e.g. clangd
set(CMAKE_EXPORT_COMPILE_COMMANDS TRUE)

# Core project settings
project(${CMAKE_PROJECT_NAME})
message("Build type: " ${CMAKE_BUILD_TYPE})

# Enable CMake support for ASM and C languages
enable_language(C ASM)

# Create an executable object type
add_executable(${CMAKE_PROJECT_NAME}
    Hardware/UI/UI_Task.c)

# Add STM32CubeMX generated sources
add_subdirectory(cmake/stm32cubemx)

# Link directories setup
target_link_directories(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user defined library search paths
)

# Add sources to executable
target_sources(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user sources here
    ${CMAKE_CURRENT_SOURCE_DIR}/System/bsp_dwt.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Hardware/Bsp_DBUS/uart_bsp.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Hardware/Mycan/Mycan.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Hardware/Damiao/damiao.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Hardware/Judge_task/Judge_task.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Hardware/judgement_info/judgement_info.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Hardware/RS485/RS485.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Hardware/UI/ui_g.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Hardware/UI/ui_interface.c

    ${CMAKE_CURRENT_SOURCE_DIR}/math/Controller/controller.c
    ${CMAKE_CURRENT_SOURCE_DIR}/math/CRC/protocol.c
    ${CMAKE_CURRENT_SOURCE_DIR}/math/Ramp/Ramp_Control.c
    ${CMAKE_CURRENT_SOURCE_DIR}/math/Kinematics/user_lib.c
    ${CMAKE_CURRENT_SOURCE_DIR}/math/Kinematics/QuaternionEKF.c
    ${CMAKE_CURRENT_SOURCE_DIR}/math/Kinematics/kalman_filter.c
    ${CMAKE_CURRENT_SOURCE_DIR}/math/SMC/SMC.c
    ${CMAKE_CURRENT_SOURCE_DIR}/math/LESO/LESO.c
    ${CMAKE_CURRENT_SOURCE_DIR}/math/MPC/MPC.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Task/chassis.c
    ${CMAKE_CURRENT_SOURCE_DIR}/Task/WaveTask.c

)

# Add include paths
target_include_directories(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user defined include paths
    ${CMAKE_CURRENT_SOURCE_DIR}/System
    ${CMAKE_CURRENT_SOURCE_DIR}/Hardware
    ${CMAKE_CURRENT_SOURCE_DIR}/math
    ${CMAKE_CURRENT_SOURCE_DIR}/Task
)

# Add project symbols (macros)
target_compile_definitions(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user defined symbols
)

# Remove wrong libob.a library dependency when using cpp files
list(REMOVE_ITEM CMAKE_C_IMPLICIT_LINK_LIBRARIES ob)

# Add linked libraries
target_link_libraries(${CMAKE_PROJECT_NAME}
    stm32cubemx

    # Add user defined libraries
    ${CMAKE_CURRENT_SOURCE_DIR}/Middlewares/Third_Party/ARM/DSP/Lib/libCMSISDSP.a
)
